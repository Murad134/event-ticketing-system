import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { withTransaction } from '../../database/pool.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableError,
} from '../../utils/errors.js';
import {
  allocateDiscountAcrossItems,
  toPaisaBigInt,
} from '../../utils/money.js';
import {
  createPromoCodeUsage,
  releaseReservedPromoUsage,
} from '../promos/promos.repo.js';
import {
  findPaymentsByBookingId,
  findRefundsByBookingId,
} from '../payments/payments.repo.js';
import { reservePromoInTransaction } from '../promos/promos.service.js';
import {
  acquireBookingIdempotencyLock,
  createBookingItems,
  createBookingRecord,
  findBookingById,
  findBookingByIdForUpdate,
  findBookingByIdempotencyKey,
  findBookingItems,
  findBookingItemsForBookings,
  findBookingsByUser,
  findOverduePendingBookingIdsForUser,
  lockEventForBooking,
  lockTicketTypesOrdered,
  releaseTicketTypeReservedInventory,
  reserveTicketTypeInventoryAtomic,
  updateBookingStatus,
} from './bookings.repo.js';

function generateBookingReference() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `BK-${datePart}-${randomPart}`;
}

async function hydrateBooking(bookingId, client = null) {
  const booking = await findBookingById(bookingId, client);
  if (!booking) {
    return null;
  }
  const items = await findBookingItems(bookingId, client);
  const payments = await findPaymentsByBookingId(bookingId, client);
  const refunds = await findRefundsByBookingId(bookingId, client);
  const { db_now: _ignored, ...cleanBooking } = booking;
  return {
    ...cleanBooking,
    items,
    payments,
    refunds,
  };
}

/**
 * Transitions a single PENDING booking to EXPIRED if expires_at <= NOW(),
 * releasing reserved_quantity and any RESERVED promo usage.
 */
export async function expireSingleBookingIfOverdue(client, bookingId) {
  const locked = await findBookingByIdForUpdate(client, bookingId);
  if (!locked || locked.status !== 'PENDING') {
    return false;
  }

  const isExpired = new Date(locked.expires_at).getTime() <= new Date(locked.db_now).getTime();
  if (!isExpired) {
    return false;
  }

  const items = await findBookingItems(bookingId, client);
  // Items already ordered by ticket_type_id ASC
  for (const item of items) {
    await releaseTicketTypeReservedInventory(client, {
      ticketTypeId: item.ticket_type_id,
      quantity: item.quantity,
    });
  }

  await releaseReservedPromoUsage(client, bookingId);
  await updateBookingStatus(client, bookingId, { status: 'EXPIRED' });
  return true;
}

export async function createBooking(user, payload, headerIdempotencyKey = null) {
  const idempotencyKey = headerIdempotencyKey?.trim() || payload.idempotencyKey || null;

  return withTransaction(async (client) => {
    if (idempotencyKey) {
      await acquireBookingIdempotencyLock(client, user.id, idempotencyKey);
      const existing = await findBookingByIdempotencyKey(client, user.id, idempotencyKey);
      if (existing) {
        const hydrated = await hydrateBooking(existing.id, client);
        return { booking: hydrated, idempotentReplay: true };
      }
    }

    const event = await lockEventForBooking(client, payload.eventId);
    if (!event) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }
    if (event.status !== 'PUBLISHED') {
      throw new ConflictError(
        `Bookings are only allowed for PUBLISHED events (current status: ${event.status})`,
        'EVENT_NOT_PUBLISHED',
      );
    }
    if (new Date(event.starts_at).getTime() <= new Date(event.db_now).getTime()) {
      throw new UnprocessableError('Cannot book tickets for an event that has already started', 'EVENT_STARTED');
    }

    // Sort items by ticketTypeId ASC to guarantee deterministic lock order and avoid deadlocks
    const sortedItems = [...payload.items].sort((a, b) =>
      a.ticketTypeId.localeCompare(b.ticketTypeId),
    );
    const sortedIds = sortedItems.map((i) => i.ticketTypeId);

    // 2. Lock ticket rows in ascending ID order
    const lockedTiers = await lockTicketTypesOrdered(client, payload.eventId, sortedIds);
    if (lockedTiers.length !== sortedItems.length) {
      throw new NotFoundError(
        'One or more ticket types were not found for this event',
        'TICKET_TYPE_NOT_FOUND',
      );
    }

    const tierMap = new Map(lockedTiers.map((t) => [t.id, t]));

    // 3 & 4. Reserve all inventory using atomic conditional UPDATEs
    const reservedItems = [];
    let subtotalPaisa = 0n;

    for (const item of sortedItems) {
      const tier = tierMap.get(item.ticketTypeId);
      const updatedTier = await reserveTicketTypeInventoryAtomic(client, {
        eventId: payload.eventId,
        ticketTypeId: item.ticketTypeId,
        quantity: item.quantity,
      });

      if (!updatedTier) {
        throw new ConflictError(
          `Insufficient seats available for ${tier.name} (${tier.tier_type})`,
          'INSUFFICIENT_INVENTORY',
        );
      }

      const unitPricePaisa = toPaisaBigInt(updatedTier.price_paisa);
      const lineTotalPaisa = unitPricePaisa * BigInt(item.quantity);
      subtotalPaisa += lineTotalPaisa;

      reservedItems.push({
        ticketTypeId: updatedTier.id,
        ticketTypeName: updatedTier.name,
        tierType: updatedTier.tier_type,
        quantity: item.quantity,
        unitPricePaisa: unitPricePaisa.toString(),
        lineTotalPaisa: lineTotalPaisa.toString(),
      });
    }

    // 5. Promo code validation and atomic reservation (if provided)
    let promoResult = null;
    let discountPaisa = 0n;
    if (payload.promoCode) {
      promoResult = await reservePromoInTransaction(client, {
        code: payload.promoCode,
        eventId: payload.eventId,
        userId: user.id,
        subtotalPaisa: subtotalPaisa.toString(),
      });
      discountPaisa = promoResult.discountPaisa;
    }

    const finalAmountPaisa = subtotalPaisa - discountPaisa;
    const allocations = allocateDiscountAcrossItems(
      reservedItems.map((i) => i.lineTotalPaisa),
      discountPaisa,
    );

    const snapshotItems = reservedItems.map((item, idx) => {
      const alloc = allocations[idx];
      const itemFinal = toPaisaBigInt(item.lineTotalPaisa) - alloc;
      return {
        ...item,
        discountAllocationPaisa: alloc.toString(),
        finalAmountPaisa: itemFinal.toString(),
      };
    });

    const booking = await createBookingRecord(client, {
      bookingReference: generateBookingReference(),
      userId: user.id,
      eventId: payload.eventId,
      promoCodeId: promoResult ? promoResult.promo.id : null,
      idempotencyKey,
      subtotalPaisa: subtotalPaisa.toString(),
      discountPaisa: discountPaisa.toString(),
      finalAmountPaisa: finalAmountPaisa.toString(),
      ttlMinutes: env.RESERVATION_TTL_MINUTES,
    });

    await createBookingItems(client, booking.id, snapshotItems);

    if (promoResult) {
      await createPromoCodeUsage(client, {
        promoCodeId: promoResult.promo.id,
        bookingId: booking.id,
        userId: user.id,
        discountPaisa: discountPaisa.toString(),
      });
    }

    const hydrated = await hydrateBooking(booking.id, client);
    return { booking: hydrated, idempotentReplay: false };
  });
}

export async function getBookingDetails(bookingId, user) {
  const existing = await findBookingById(bookingId);
  if (!existing) {
    throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
  }
  if (user.role !== 'ADMIN' && existing.user_id !== user.id) {
    throw new ForbiddenError('You do not have permission to view this booking');
  }

  if (existing.status === 'PENDING') {
    await withTransaction(async (client) => {
      await expireSingleBookingIfOverdue(client, bookingId);
    });
  }

  return hydrateBooking(bookingId);
}

export async function getMyBookings(user, filters) {
  const overdueIds = await findOverduePendingBookingIdsForUser(user.id);
  if (overdueIds.length > 0) {
    await withTransaction(async (client) => {
      for (const id of overdueIds) {
        await expireSingleBookingIfOverdue(client, id);
      }
    });
  }

  const { rows, total } = await findBookingsByUser({
    userId: user.id,
    status: filters.status,
    page: filters.page,
    limit: filters.limit,
  });

  const items = await findBookingItemsForBookings(rows.map((r) => r.id));
  const itemsByBooking = new Map();
  for (const item of items) {
    if (!itemsByBooking.has(item.booking_id)) {
      itemsByBooking.set(item.booking_id, []);
    }
    itemsByBooking.get(item.booking_id).push(item);
  }

  return {
    items: rows.map((row) => ({
      ...row,
      items: itemsByBooking.get(row.id) ?? [],
    })),
    meta: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit) || 0,
    },
  };
}

export async function cancelPendingBooking(bookingId, user) {
  return withTransaction(async (client) => {
    const locked = await findBookingByIdForUpdate(client, bookingId);
    if (!locked) {
      throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
    }

    if (user.role !== 'ADMIN' && locked.user_id !== user.id) {
      throw new ForbiddenError('You do not have permission to cancel this booking');
    }

    if (locked.status !== 'PENDING') {
      throw new ConflictError(
        `Only PENDING bookings can be cancelled (current status: ${locked.status})`,
        'INVALID_BOOKING_TRANSITION',
      );
    }

    const items = await findBookingItems(bookingId, client);
    const isExpired = new Date(locked.expires_at).getTime() <= new Date(locked.db_now).getTime();

    for (const item of items) {
      await releaseTicketTypeReservedInventory(client, {
        ticketTypeId: item.ticket_type_id,
        quantity: item.quantity,
      });
    }

    await releaseReservedPromoUsage(client, bookingId);

    if (isExpired) {
      await updateBookingStatus(client, bookingId, { status: 'EXPIRED' });
      throw new ConflictError(
        'Booking reservation has already expired',
        'BOOKING_EXPIRED',
      );
    }

    await updateBookingStatus(client, bookingId, {
      status: 'CANCELLED',
      cancelledAt: new Date().toISOString(),
    });

    return hydrateBooking(bookingId, client);
  });
}
