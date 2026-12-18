import { query } from '../../database/pool.js';

export async function getEventFinancialAggregates(eventId) {
  const result = await query(
    `SELECT
       COUNT(DISTINCT p.id) FILTER (WHERE p.status = 'SUCCEEDED')::int AS successful_payments_count,
       COALESCE(SUM(p.amount_paisa) FILTER (WHERE p.status = 'SUCCEEDED'), 0)::bigint AS gross_payments_paisa,
       COALESCE(SUM(p.platform_fee_paisa) FILTER (WHERE p.status = 'SUCCEEDED'), 0)::bigint AS platform_fees_paisa,
       (
         SELECT COUNT(*)::int
         FROM refunds r
         JOIN bookings rb ON rb.id = r.booking_id
         WHERE rb.event_id = $1 AND r.status = 'SUCCEEDED'
       ) AS refunds_count,
       (
         SELECT COALESCE(SUM(r.refund_amount_paisa), 0)::bigint
         FROM refunds r
         JOIN bookings rb ON rb.id = r.booking_id
         WHERE rb.event_id = $1 AND r.status = 'SUCCEEDED'
       ) AS refunds_paisa,
       (
         SELECT COALESCE(SUM(r.reversed_platform_fee_paisa), 0)::bigint
         FROM refunds r
         JOIN bookings rb ON rb.id = r.booking_id
         WHERE rb.event_id = $1 AND r.status = 'SUCCEEDED'
       ) AS reversed_platform_fees_paisa
     FROM bookings b
     LEFT JOIN payments p ON p.booking_id = b.id
     WHERE b.event_id = $1`,
    [eventId],
  );
  return result.rows[0];
}
