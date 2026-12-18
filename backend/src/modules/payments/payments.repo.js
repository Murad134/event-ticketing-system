import { query } from '../../database/pool.js';

const PAYMENT_COLUMNS = `
  id,
  booking_id,
  payment_reference,
  idempotency_key,
  amount_paisa,
  platform_fee_paisa,
  status,
  provider_ref,
  paid_at,
  created_at
`;

const REFUND_COLUMNS = `
  id,
  booking_id,
  payment_id,
  refund_reference,
  idempotency_key,
  refund_percentage,
  refund_amount_paisa,
  reversed_platform_fee_paisa,
  reason,
  status,
  created_at
`;

export async function acquirePaymentActionLock(client, scope, key) {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [scope, key]);
}

export async function findPaymentByIdempotencyKey(client, idempotencyKey) {
  const result = await client.query(
    `SELECT ${PAYMENT_COLUMNS}
     FROM payments
     WHERE idempotency_key = $1`,
    [idempotencyKey],
  );
  return result.rows[0] ?? null;
}

export async function findSucceededPaymentByBookingIdForUpdate(client, bookingId) {
  const result = await client.query(
    `SELECT ${PAYMENT_COLUMNS}
     FROM payments
     WHERE booking_id = $1 AND status = 'SUCCEEDED'
     FOR UPDATE`,
    [bookingId],
  );
  return result.rows[0] ?? null;
}

export async function findPaymentsByBookingId(bookingId, client = null) {
  const executor = client ?? { query };
  const result = await executor.query(
    `SELECT ${PAYMENT_COLUMNS}
     FROM payments
     WHERE booking_id = $1
     ORDER BY created_at DESC`,
    [bookingId],
  );
  return result.rows;
}

export async function createPaymentRecord(
  client,
  {
    bookingId,
    paymentReference,
    idempotencyKey,
    amountPaisa,
    platformFeePaisa,
    providerRef,
  },
) {
  const result = await client.query(
    `INSERT INTO payments (
       booking_id, payment_reference, idempotency_key,
       amount_paisa, platform_fee_paisa, status, provider_ref, paid_at
     )
     VALUES ($1, $2, $3, $4, $5, 'SUCCEEDED', $6, NOW())
     RETURNING ${PAYMENT_COLUMNS}`,
    [bookingId, paymentReference, idempotencyKey, amountPaisa, platformFeePaisa, providerRef],
  );
  return result.rows[0];
}

export async function findRefundByIdempotencyKey(client, idempotencyKey) {
  const result = await client.query(
    `SELECT ${REFUND_COLUMNS}
     FROM refunds
     WHERE idempotency_key = $1`,
    [idempotencyKey],
  );
  return result.rows[0] ?? null;
}

export async function findSucceededRefundByPaymentId(client, paymentId) {
  const result = await client.query(
    `SELECT ${REFUND_COLUMNS}
     FROM refunds
     WHERE payment_id = $1 AND status = 'SUCCEEDED'`,
    [paymentId],
  );
  return result.rows[0] ?? null;
}

export async function findRefundsByBookingId(bookingId, client = null) {
  const executor = client ?? { query };
  const result = await executor.query(
    `SELECT ${REFUND_COLUMNS}
     FROM refunds
     WHERE booking_id = $1
     ORDER BY created_at DESC`,
    [bookingId],
  );
  return result.rows;
}

export async function createRefundRecord(
  client,
  {
    bookingId,
    paymentId,
    refundReference,
    idempotencyKey,
    refundPercentage,
    refundAmountPaisa,
    reversedPlatformFeePaisa,
    reason,
  },
) {
  const result = await client.query(
    `INSERT INTO refunds (
       booking_id, payment_id, refund_reference, idempotency_key,
       refund_percentage, refund_amount_paisa, reversed_platform_fee_paisa, reason, status
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'SUCCEEDED')
     RETURNING ${REFUND_COLUMNS}`,
    [
      bookingId,
      paymentId,
      refundReference,
      idempotencyKey,
      refundPercentage,
      refundAmountPaisa,
      reversedPlatformFeePaisa,
      reason,
    ],
  );
  return result.rows[0];
}
