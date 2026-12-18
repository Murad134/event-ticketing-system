import { withTransaction } from '../database/pool.js';
import {
  findBookingItems,
  releaseTicketTypeReservedInventory,
  updateBookingStatus,
} from '../modules/bookings/bookings.repo.js';
import { releaseReservedPromoUsage } from '../modules/promos/promos.repo.js';

/**
 * Processes one batch of overdue PENDING bookings using SELECT ... FOR UPDATE SKIP LOCKED.
 * Safe for multiple concurrent worker instances and crash/restart recovery.
 */
export async function processExpiredBookingsBatch({ batchSize = 50 } = {}) {
  return withTransaction(async (client) => {
    const overdueResult = await client.query(
      `SELECT id
       FROM bookings
       WHERE status = 'PENDING'
         AND expires_at <= NOW()
       ORDER BY expires_at ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [batchSize],
    );

    const bookingIds = overdueResult.rows.map((r) => r.id);
    if (bookingIds.length === 0) {
      return [];
    }

    for (const bookingId of bookingIds) {
      const items = await findBookingItems(bookingId, client);
      for (const item of items) {
        await releaseTicketTypeReservedInventory(client, {
          ticketTypeId: item.ticket_type_id,
          quantity: item.quantity,
        });
      }

      await releaseReservedPromoUsage(client, bookingId);
      await updateBookingStatus(client, bookingId, { status: 'EXPIRED' });
    }

    return bookingIds;
  });
}

/**
 * Drains all currently overdue PENDING bookings in bounded batches (recovery-safe).
 */
export async function runExpirationSweep({ batchSize = 50, logger = console } = {}) {
  let totalExpired = 0;

  while (true) {
    const expiredIds = await processExpiredBookingsBatch({ batchSize });
    totalExpired += expiredIds.length;
    if (expiredIds.length < batchSize) {
      break;
    }
  }

  if (totalExpired > 0) {
    logger.info(`Expiration worker expired ${totalExpired} overdue PENDING booking(s).`);
  }

  return totalExpired;
}
