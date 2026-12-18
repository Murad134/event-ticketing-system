import { query } from '../../database/pool.js';

const PROMO_COLUMNS = `
  id,
  event_id,
  created_by,
  code,
  discount_type,
  discount_value,
  max_uses,
  used_count,
  max_uses_per_user,
  min_purchase_paisa,
  valid_from,
  valid_until,
  is_active,
  created_at,
  updated_at
`;

export async function createPromoCode({
  eventId,
  createdBy,
  code,
  discountType,
  discountValue,
  maxUses,
  maxUsesPerUser,
  minPurchasePaisa,
  validFrom,
  validUntil,
  isActive,
}) {
  const result = await query(
    `INSERT INTO promo_codes (
       event_id, created_by, code, discount_type, discount_value,
       max_uses, max_uses_per_user, min_purchase_paisa, valid_from, valid_until, is_active
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::timestamptz, NOW()), $10, $11)
     RETURNING ${PROMO_COLUMNS}`,
    [
      eventId,
      createdBy,
      code,
      discountType,
      discountValue,
      maxUses,
      maxUsesPerUser,
      minPurchasePaisa,
      validFrom ?? null,
      validUntil,
      isActive,
    ],
  );
  return result.rows[0];
}

export async function findPromoById(id, client = null) {
  const executor = client ?? { query };
  const result = await executor.query(
    `SELECT ${PROMO_COLUMNS}
     FROM promo_codes
     WHERE id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function findPromoByCode(code, client = null) {
  const executor = client ?? { query };
  const result = await executor.query(
    `SELECT ${PROMO_COLUMNS}, NOW() AS db_now
     FROM promo_codes
     WHERE code = $1`,
    [code],
  );
  return result.rows[0] ?? null;
}

export async function findPromoByCodeForUpdate(client, code) {
  const result = await client.query(
    `SELECT ${PROMO_COLUMNS}, NOW() AS db_now
     FROM promo_codes
     WHERE code = $1
     FOR UPDATE`,
    [code],
  );
  return result.rows[0] ?? null;
}

export async function countUserPromoUsages(client, { promoCodeId, userId }) {
  const result = await client.query(
    `SELECT COUNT(*)::int AS active_uses
     FROM promo_code_usages
     WHERE promo_code_id = $1
       AND user_id = $2
       AND status IN ('RESERVED', 'CONSUMED')`,
    [promoCodeId, userId],
  );
  return result.rows[0].active_uses;
}

export async function incrementPromoUsedCountAtomic(client, promoCodeId) {
  const result = await client.query(
    `UPDATE promo_codes
     SET used_count = used_count + 1,
         updated_at = NOW()
     WHERE id = $1
       AND used_count < max_uses
     RETURNING ${PROMO_COLUMNS}`,
    [promoCodeId],
  );
  return result.rows[0] ?? null;
}

export async function createPromoCodeUsage(
  client,
  { promoCodeId, bookingId, userId, discountPaisa },
) {
  const result = await client.query(
    `INSERT INTO promo_code_usages (promo_code_id, booking_id, user_id, discount_paisa, status)
     VALUES ($1, $2, $3, $4, 'RESERVED')
     RETURNING id, promo_code_id, booking_id, user_id, discount_paisa, status, applied_at, consumed_at, released_at`,
    [promoCodeId, bookingId, userId, discountPaisa],
  );
  return result.rows[0];
}

export async function releaseReservedPromoUsage(client, bookingId) {
  const usageResult = await client.query(
    `UPDATE promo_code_usages
     SET status = 'RELEASED',
         released_at = NOW()
     WHERE booking_id = $1
       AND status = 'RESERVED'
     RETURNING id, promo_code_id, booking_id, user_id, discount_paisa, status, released_at`,
    [bookingId],
  );

  const released = usageResult.rows[0] ?? null;
  if (!released) {
    return null;
  }

  await client.query(
    `UPDATE promo_codes
     SET used_count = GREATEST(used_count - 1, 0),
         updated_at = NOW()
     WHERE id = $1`,
    [released.promo_code_id],
  );

  return released;
}

export async function consumeReservedPromoUsage(client, bookingId) {
  const result = await client.query(
    `UPDATE promo_code_usages
     SET status = 'CONSUMED',
         consumed_at = NOW()
     WHERE booking_id = $1
       AND status = 'RESERVED'
     RETURNING id, promo_code_id, booking_id, user_id, discount_paisa, status, consumed_at`,
    [bookingId],
  );
  return result.rows[0] ?? null;
}

export async function updatePromoActiveStatus(id, isActive) {
  const result = await query(
    `UPDATE promo_codes
     SET is_active = $1,
         updated_at = NOW()
     WHERE id = $2
     RETURNING ${PROMO_COLUMNS}`,
    [isActive, id],
  );
  return result.rows[0] ?? null;
}

export async function listPromos({ organizerId = null, eventId = null, isActive, page = 1, limit = 20 }) {
  const conditions = [];
  const params = [];
  let idx = 1;

  if (organizerId) {
    conditions.push(`(p.created_by = $${idx} OR e.organizer_id = $${idx})`);
    params.push(organizerId);
    idx += 1;
  }
  if (eventId) {
    conditions.push(`p.event_id = $${idx}`);
    params.push(eventId);
    idx += 1;
  }
  if (isActive !== undefined) {
    conditions.push(`p.is_active = $${idx}`);
    params.push(isActive);
    idx += 1;
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  const countResult = await query(
    `SELECT COUNT(*)::int AS total
     FROM promo_codes p
     LEFT JOIN events e ON e.id = p.event_id
     ${whereSql}`,
    params,
  );

  const listResult = await query(
    `SELECT
       p.id, p.event_id, p.created_by, p.code, p.discount_type, p.discount_value,
       p.max_uses, p.used_count, p.max_uses_per_user, p.min_purchase_paisa,
       p.valid_from, p.valid_until, p.is_active, p.created_at, p.updated_at,
       e.title AS event_title
     FROM promo_codes p
     LEFT JOIN events e ON e.id = p.event_id
     ${whereSql}
     ORDER BY p.created_at DESC
     LIMIT $${idx} OFFSET $${idx + 1}`,
    [...params, limit, offset],
  );

  return {
    rows: listResult.rows,
    total: countResult.rows[0].total,
  };
}
