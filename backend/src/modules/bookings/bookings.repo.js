import { query } from '../../database/pool.js';

const BOOKING_COLUMNS = `
  b.id,
  b.booking_reference,
  b.user_id,
  b.event_id,
  b.promo_code_id,
  b.idempotency_key,
  b.status,
  b.subtotal_paisa,
  b.discount_paisa,
  b.final_amount_paisa,
  b.expires_at,
  b.confirmed_at,
  b.cancelled_at,
  b.created_at,
  b.updated_at
`;

export async function acquireBookingIdempotencyLock(client, userId, idempotencyKey) {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [
    userId,
    idempotencyKey,
  ]);
}

export async function findBookingByIdempotencyKey(client, userId, idempotencyKey) {
  const result = await client.query(
    `SELECT ${BOOKING_COLUMNS}
     FROM bookings b
     WHERE b.user_id = $1 AND b.idempotency_key = $2`,
    [userId, idempotencyKey],
  );
  return result.rows[0] ?? null;
}

export async function lockEventForBooking(client, eventId) {
  const result = await client.query(
    `SELECT id, organizer_id, title, venue, starts_at, total_capacity, status, NOW() AS db_now
     FROM events
     WHERE id = $1
     FOR SHARE`,
    [eventId],
  );
  return result.rows[0] ?? null;
}

export async function lockTicketTypesOrdered(client, eventId, sortedTicketTypeIds) {
  const result = await client.query(
    `SELECT id, event_id, tier_type, name, price_paisa, capacity, reserved_quantity, sold_quantity
     FROM ticket_types
     WHERE event_id = $1 AND id = ANY($2::uuid[])
     ORDER BY id ASC
     FOR UPDATE`,
    [eventId, sortedTicketTypeIds],
  );
  return result.rows;
}

export async function reserveTicketTypeInventoryAtomic(client, { eventId, ticketTypeId, quantity }) {
  const result = await client.query(
    `UPDATE ticket_types
     SET reserved_quantity = reserved_quantity + $1,
         updated_at = NOW()
     WHERE id = $2
       AND event_id = $3
       AND (reserved_quantity + sold_quantity + $1) <= capacity
     RETURNING id, event_id, tier_type, name, price_paisa, capacity, reserved_quantity, sold_quantity`,
    [quantity, ticketTypeId, eventId],
  );
  return result.rows[0] ?? null;
}

export async function releaseTicketTypeReservedInventory(client, { ticketTypeId, quantity }) {
  const result = await client.query(
    `UPDATE ticket_types
     SET reserved_quantity = GREATEST(reserved_quantity - $1, 0),
         updated_at = NOW()
     WHERE id = $2
     RETURNING id, reserved_quantity, sold_quantity`,
    [quantity, ticketTypeId],
  );
  return result.rows[0] ?? null;
}

export async function convertReservedToSoldInventory(client, { ticketTypeId, quantity }) {
  const result = await client.query(
    `UPDATE ticket_types
     SET reserved_quantity = reserved_quantity - $1,
         sold_quantity = sold_quantity + $1,
         updated_at = NOW()
     WHERE id = $2
       AND reserved_quantity >= $1
     RETURNING id, reserved_quantity, sold_quantity`,
    [quantity, ticketTypeId],
  );
  return result.rows[0] ?? null;
}

export async function releaseTicketTypeSoldInventory(client, { ticketTypeId, quantity }) {
  const result = await client.query(
    `UPDATE ticket_types
     SET sold_quantity = GREATEST(sold_quantity - $1, 0),
         updated_at = NOW()
     WHERE id = $2
     RETURNING id, reserved_quantity, sold_quantity`,
    [quantity, ticketTypeId],
  );
  return result.rows[0] ?? null;
}

export async function markBookingConfirmed(client, bookingId) {
  const result = await client.query(
    `UPDATE bookings
     SET status = 'CONFIRMED',
         confirmed_at = NOW(),
         updated_at = NOW()
     WHERE id = $1 AND status = 'PENDING'
     RETURNING ${BOOKING_COLUMNS.replaceAll('b.', '')}`,
    [bookingId],
  );
  return result.rows[0] ?? null;
}

export async function findActiveBookingsForEventForUpdate(client, eventId) {
  const result = await client.query(
    `SELECT ${BOOKING_COLUMNS.replaceAll('b.', '')}
     FROM bookings
     WHERE event_id = $1
       AND status IN ('PENDING', 'CONFIRMED')
     ORDER BY id ASC
     FOR UPDATE`,
    [eventId],
  );
  return result.rows;
}

export async function createBookingRecord(
  client,
  {
    bookingReference,
    userId,
    eventId,
    promoCodeId,
    idempotencyKey,
    subtotalPaisa,
    discountPaisa,
    finalAmountPaisa,
    ttlMinutes,
  },
) {
  const result = await client.query(
    `INSERT INTO bookings (
       booking_reference, user_id, event_id, promo_code_id, idempotency_key,
       status, subtotal_paisa, discount_paisa, final_amount_paisa, expires_at
     )
     VALUES (
       $1, $2, $3, $4, $5,
       'PENDING', $6, $7, $8, NOW() + ($9::int * INTERVAL '1 minute')
     )
     RETURNING ${BOOKING_COLUMNS.replaceAll('b.', '')}`,
    [
      bookingReference,
      userId,
      eventId,
      promoCodeId,
      idempotencyKey,
      subtotalPaisa,
      discountPaisa,
      finalAmountPaisa,
      ttlMinutes,
    ],
  );
  return result.rows[0];
}

export async function createBookingItems(client, bookingId, items) {
  const inserted = [];
  for (const item of items) {
    const result = await client.query(
      `INSERT INTO booking_items (
         booking_id, ticket_type_id, ticket_type_name, tier_type,
         quantity, unit_price_paisa, line_total_paisa, discount_allocation_paisa, final_amount_paisa
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, booking_id, ticket_type_id, ticket_type_name, tier_type,
                 quantity, unit_price_paisa, line_total_paisa, discount_allocation_paisa, final_amount_paisa`,
      [
        bookingId,
        item.ticketTypeId,
        item.ticketTypeName,
        item.tierType,
        item.quantity,
        item.unitPricePaisa,
        item.lineTotalPaisa,
        item.discountAllocationPaisa,
        item.finalAmountPaisa,
      ],
    );
    inserted.push(result.rows[0]);
  }
  return inserted;
}

export async function findBookingById(bookingId, client = null) {
  const executor = client ?? { query };
  const result = await executor.query(
    `SELECT ${BOOKING_COLUMNS},
            e.title AS event_title,
            e.venue AS event_venue,
            e.starts_at AS event_starts_at,
            e.status AS event_status,
            pc.code AS promo_code,
            NOW() AS db_now
     FROM bookings b
     JOIN events e ON e.id = b.event_id
     LEFT JOIN promo_codes pc ON pc.id = b.promo_code_id
     WHERE b.id = $1`,
    [bookingId],
  );
  return result.rows[0] ?? null;
}

export async function findBookingByIdForUpdate(client, bookingId) {
  const result = await client.query(
    `SELECT ${BOOKING_COLUMNS.replaceAll('b.', '')}, NOW() AS db_now
     FROM bookings
     WHERE id = $1
     FOR UPDATE`,
    [bookingId],
  );
  return result.rows[0] ?? null;
}

export async function findBookingItems(bookingId, client = null) {
  const executor = client ?? { query };
  const result = await executor.query(
    `SELECT id, booking_id, ticket_type_id, ticket_type_name, tier_type,
            quantity, unit_price_paisa, line_total_paisa, discount_allocation_paisa, final_amount_paisa
     FROM booking_items
     WHERE booking_id = $1
     ORDER BY ticket_type_id ASC`,
    [bookingId],
  );
  return result.rows;
}

export async function findBookingItemsForBookings(bookingIds) {
  if (!bookingIds.length) {
    return [];
  }
  const result = await query(
    `SELECT id, booking_id, ticket_type_id, ticket_type_name, tier_type,
            quantity, unit_price_paisa, line_total_paisa, discount_allocation_paisa, final_amount_paisa
     FROM booking_items
     WHERE booking_id = ANY($1::uuid[])
     ORDER BY ticket_type_id ASC`,
    [bookingIds],
  );
  return result.rows;
}

export async function updateBookingStatus(client, bookingId, { status, cancelledAt = null }) {
  const result = await client.query(
    `UPDATE bookings
     SET status = $1,
         cancelled_at = COALESCE($2, cancelled_at),
         updated_at = NOW()
     WHERE id = $3
     RETURNING ${BOOKING_COLUMNS.replaceAll('b.', '')}`,
    [status, cancelledAt, bookingId],
  );
  return result.rows[0] ?? null;
}

export async function findOverduePendingBookingIdsForUser(userId) {
  const result = await query(
    `SELECT id
     FROM bookings
     WHERE user_id = $1
       AND status = 'PENDING'
       AND expires_at <= NOW()`,
    [userId],
  );
  return result.rows.map((r) => r.id);
}

export async function findBookingsByUser({ userId, status, page = 1, limit = 20 }) {
  const conditions = ['b.user_id = $1'];
  const params = [userId];
  let idx = 2;

  if (status) {
    conditions.push(`b.status = $${idx}`);
    params.push(status);
    idx += 1;
  }

  const whereSql = `WHERE ${conditions.join(' AND ')}`;
  const offset = (page - 1) * limit;

  const countResult = await query(
    `SELECT COUNT(*)::int AS total
     FROM bookings b
     ${whereSql}`,
    params,
  );

  const listResult = await query(
    `SELECT ${BOOKING_COLUMNS},
            e.title AS event_title,
            e.venue AS event_venue,
            e.starts_at AS event_starts_at,
            e.status AS event_status,
            pc.code AS promo_code
     FROM bookings b
     JOIN events e ON e.id = b.event_id
     LEFT JOIN promo_codes pc ON pc.id = b.promo_code_id
     ${whereSql}
     ORDER BY b.created_at DESC
     LIMIT $${idx} OFFSET $${idx + 1}`,
    [...params, limit, offset],
  );

  return {
    rows: listResult.rows,
    total: countResult.rows[0].total,
  };
}
