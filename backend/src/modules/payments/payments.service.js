import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { withTransaction } from '../../database/pool.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableError,
} from '../../utils/errors.js';
import { calculatePlatformFee } from '../../utils/money.js';
import {
  convertReservedToSoldInventory,
  findBookingById,
  findBookingByIdForUpdate,
  findBookingItems,
  lockEventForBooking,
  markBookingConfirmed,
  releaseTicketTypeReservedInventory,
  releaseTicketTypeSoldInventory,
  updateBookingStatus,
} from '../bookings/bookings.repo.js';
import {
  consumeReservedPromoUsage,
  releaseReservedPromoUsage,
} from '../promos/promos.repo.js';
import {
  acquirePaymentActionLock,
  createPaymentRecord,
  createRefundRecord,
  findPaymentByIdempotencyKey,
  findRefundByIdempotencyKey,
  findSucceededPaymentByBookingIdForUpdate,
  findSucceededRefundByPaymentId,
} from './payments.repo.js';
import { calculateRefundFinancials, evaluateRefundPolicy } from './refund.policy.js';

function generateReference(prefix) {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${prefix}-${datePart}-${randomPart}`;
}

export async function payBooking(bookingId, user, payload = {}, headerIdempotencyKey = null) {
  const idempotencyKey =
    headerIdempotencyKey?.trim() || payload.idempotencyKey || crypto.randomUUID();

  // Read event_id first so lock order is strictly events -> bookings -> ticket_types
  const initialBooking = await findBookingById(bookingId);
  if (!initialBooking) {
    throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
  }

  const outcome = await withTransaction(async (client) => {
    await acquirePaymentActionLock(client, 'pay', idempotencyKey);

    const event = await lockEventForBooking(client, initialBooking.event_id);
    const lockedBooking = await findBookingByIdForUpdate(client, bookingId);
    if (!lockedBooking || !event) {
      throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
    }

    if (user.role !== 'ADMIN' && lockedBooking.user_id !== user.id) {
      throw new ForbiddenError('You do not have permission to pay for this booking');
    }

    // Idempotent replay check
    const existingByKey = await findPaymentByIdempotencyKey(client, idempotencyKey);
    if (existingByKey) {
      if (existingByKey.booking_id !== bookingId) {
        throw new ConflictError(
          'Idempotency key has already been used for a different booking',
          'IDEMPOTENCY_KEY_CONFLICT',
        );
      }
      if (existingByKey.status === 'SUCCEEDED') {
        const currentBooking = await findBookingById(bookingId, client);
        const items = await findBookingItems(bookingId, client);
        return {
          outcomeType: 'REPLAY',
          payment: existingByKey,
          booking: { ...currentBooking, items },
        };
      }
    }

    if (lockedBooking.status === 'CONFIRMED') {
      throw new ConflictError('Booking has already been paid and confirmed', 'ALREADY_PAID');
    }

    if (lockedBooking.status === 'EXPIRED') {
      throw new ConflictError(
        'Booking reservation has expired and its seats were released',
        'BOOKING_EXPIRED',
      );
    }

    if (lockedBooking.status !== 'PENDING') {
      throw new ConflictError(
        `Only PENDING bookings can be paid (current status: ${lockedBooking.status})`,
        'INVALID_BOOKING_STATUS',
      );
    }

    const items = await findBookingItems(bookingId, client);

    // If event was cancelled, cancel pending booking and commit release
    if (event.status !== 'PUBLISHED') {
      for (const item of items) {
        await releaseTicketTypeReservedInventory(client, {
          ticketTypeId: item.ticket_type_id,
          quantity: item.quantity,
        });
      }
      await releaseReservedPromoUsage(client, bookingId);
      await updateBookingStatus(client, bookingId, {
        status: 'CANCELLED',
        cancelledAt: new Date().toISOString(),
      });
      return {
        outcomeType: 'EVENT_UNAVAILABLE',
        eventStatus: event.status,
      };
    }

    // Lazy expiration check inside booking lock; commit EXPIRED state before rejecting
    const isExpired =
      new Date(lockedBooking.expires_at).getTime() <= new Date(lockedBooking.db_now).getTime();
    if (isExpired) {
      for (const item of items) {
        await releaseTicketTypeReservedInventory(client, {
          ticketTypeId: item.ticket_type_id,
          quantity: item.quantity,
        });
      }
      await releaseReservedPromoUsage(client, bookingId);
      await updateBookingStatus(client, bookingId, { status: 'EXPIRED' });
      return { outcomeType: 'EXPIRED' };
    }

    // Convert reserved_quantity -> sold_quantity in ascending ticket_type_id order
    for (const item of items) {
      const converted = await convertReservedToSoldInventory(client, {
        ticketTypeId: item.ticket_type_id,
        quantity: item.quantity,
      });
      if (!converted) {
        throw new ConflictError(
          'Reserved inventory is no longer available for confirmation',
          'INVENTORY_CONVERSION_FAILED',
        );
      }
    }

    const platformFeePaisa = calculatePlatformFee(
      lockedBooking.final_amount_paisa,
      env.PLATFORM_FEE_PERCENT,
    );
    const paymentReference = generateReference('PAY');

    const payment = await createPaymentRecord(client, {
      bookingId,
      paymentReference,
      idempotencyKey,
      amountPaisa: lockedBooking.final_amount_paisa,
      platformFeePaisa: platformFeePaisa.toString(),
      providerRef: `MOCK-${payload.paymentMethod || 'CARD'}-${paymentReference}`,
    });

    await markBookingConfirmed(client, bookingId);
    await consumeReservedPromoUsage(client, bookingId);

    const updatedBooking = await findBookingById(bookingId, client);
    return {
      outcomeType: 'PAID',
      payment,
      booking: { ...updatedBooking, items },
    };
  });

  if (outcome.outcomeType === 'EXPIRED') {
    throw new ConflictError(
      'Booking reservation has expired and its seats were released',
      'BOOKING_EXPIRED',
    );
  }

  if (outcome.outcomeType === 'EVENT_UNAVAILABLE') {
    throw new ConflictError(
      `Event is ${outcome.eventStatus}; reservation has been cancelled`,
      'EVENT_NOT_PUBLISHED',
    );
  }

  return {
    payment: outcome.payment,
    booking: outcome.booking,
    idempotentReplay: outcome.outcomeType === 'REPLAY',
  };
}

/**
 * Shared atomic refund execution used by customer/admin refund endpoint and event cancellation.
 */
export async function executeRefundInsideTransaction(
  client,
  { booking, event, idempotencyKey, reasonOverride = null },
) {
  const payment = await findSucceededPaymentByBookingIdForUpdate(client, booking.id);
  if (!payment) {
    throw new NotFoundError('No successful payment found for this booking', 'PAYMENT_NOT_FOUND');
  }

  const existingRefund = await findSucceededRefundByPaymentId(client, payment.id);
  if (existingRefund) {
    throw new ConflictError('This booking has already been refunded', 'ALREADY_REFUNDED');
  }

  const policy = evaluateRefundPolicy({
    eventStatus: event.status,
    startsAt: event.starts_at,
    now: booking.db_now ?? new Date(),
  });

  if (!policy.eligible) {
    throw new UnprocessableError(
      'Refund window closed (<24 hours before event). 0% refund applies; booking remains confirmed.',
      'REFUND_WINDOW_CLOSED',
      { refundPercentage: 0, policyReason: policy.policyReason },
    );
  }

  const { refundAmountPaisa, reversedPlatformFeePaisa } = calculateRefundFinancials({
    paymentAmountPaisa: payment.amount_paisa,
    platformFeePaisa: payment.platform_fee_paisa,
    refundPercentage: policy.refundPercentage,
    feePercent: env.PLATFORM_FEE_PERCENT,
  });

  const refundReason =
    event.status === 'CANCELLED' ? 'EVENT_CANCELLED' : reasonOverride || 'CUSTOMER_REQUEST';

  const refund = await createRefundRecord(client, {
    bookingId: booking.id,
    paymentId: payment.id,
    refundReference: generateReference('REF'),
    idempotencyKey,
    refundPercentage: policy.refundPercentage,
    refundAmountPaisa: refundAmountPaisa.toString(),
    reversedPlatformFeePaisa: reversedPlatformFeePaisa.toString(),
    reason: refundReason,
  });

  const items = await findBookingItems(booking.id, client);
  for (const item of items) {
    await releaseTicketTypeSoldInventory(client, {
      ticketTypeId: item.ticket_type_id,
      quantity: item.quantity,
    });
  }

  await updateBookingStatus(client, booking.id, {
    status: 'REFUNDED',
    cancelledAt: new Date().toISOString(),
  });

  // Note: CONSUMED promo usage is intentionally NOT restored on refunds.
  return { refund, items };
}

export async function refundBooking(bookingId, user, payload = {}, headerIdempotencyKey = null) {
  const idempotencyKey =
    headerIdempotencyKey?.trim() || payload.idempotencyKey || crypto.randomUUID();

  const initialBooking = await findBookingById(bookingId);
  if (!initialBooking) {
    throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
  }

  return withTransaction(async (client) => {
    await acquirePaymentActionLock(client, 'refund', idempotencyKey);

    const event = await lockEventForBooking(client, initialBooking.event_id);
    const lockedBooking = await findBookingByIdForUpdate(client, bookingId);
    if (!lockedBooking || !event) {
      throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
    }

    if (user.role !== 'ADMIN' && lockedBooking.user_id !== user.id) {
      throw new ForbiddenError('You do not have permission to refund this booking');
    }

    const existingByKey = await findRefundByIdempotencyKey(client, idempotencyKey);
    if (existingByKey) {
      if (existingByKey.booking_id !== bookingId) {
        throw new ConflictError(
          'Idempotency key has already been used for a different booking',
          'IDEMPOTENCY_KEY_CONFLICT',
        );
      }
      if (existingByKey.status === 'SUCCEEDED') {
        const currentBooking = await findBookingById(bookingId, client);
        const items = await findBookingItems(bookingId, client);
        return {
          refund: existingByKey,
          booking: { ...currentBooking, items },
          idempotentReplay: true,
        };
      }
    }

    if (lockedBooking.status === 'REFUNDED') {
      throw new ConflictError('Booking has already been refunded', 'ALREADY_REFUNDED');
    }

    if (lockedBooking.status !== 'CONFIRMED') {
      throw new ConflictError(
        `Only CONFIRMED bookings can be refunded (current status: ${lockedBooking.status})`,
        'INVALID_BOOKING_STATUS',
      );
    }

    const reason =
      user.role === 'ADMIN' && payload.reason === 'ADMIN_OVERRIDE'
        ? 'ADMIN_OVERRIDE'
        : 'CUSTOMER_REQUEST';

    const { refund, items } = await executeRefundInsideTransaction(client, {
      booking: lockedBooking,
      event,
      idempotencyKey,
      reasonOverride: reason,
    });

    const updatedBooking = await findBookingById(bookingId, client);
    return {
      refund,
      booking: { ...updatedBooking, items },
      idempotentReplay: false,
    };
  });
}
