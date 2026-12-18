import { sendCreated, sendSuccess } from '../../utils/response.js';
import {
  cancelPendingBooking,
  createBooking,
  getBookingDetails,
  getMyBookings,
} from './bookings.service.js';

export async function createBookingHandler(req, res, next) {
  try {
    const headerKey = req.get('Idempotency-Key') ?? null;
    const { booking, idempotentReplay } = await createBooking(req.user, req.body, headerKey);

    if (idempotentReplay) {
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Existing booking returned for idempotency key',
        data: { booking, idempotentReplay: true },
      });
    }

    return sendCreated(res, {
      message: 'Booking reserved successfully. Complete payment within 10 minutes.',
      data: { booking, idempotentReplay: false },
    });
  } catch (err) {
    return next(err);
  }
}

export async function getMyBookingsHandler(req, res, next) {
  try {
    const result = await getMyBookings(req.user, req.query);
    return sendSuccess(res, {
      message: 'Bookings fetched successfully',
      data: { bookings: result.items },
      meta: result.meta,
    });
  } catch (err) {
    return next(err);
  }
}

export async function getBookingHandler(req, res, next) {
  try {
    const booking = await getBookingDetails(req.params.id, req.user);
    return sendSuccess(res, {
      message: 'Booking fetched successfully',
      data: { booking },
    });
  } catch (err) {
    return next(err);
  }
}

export async function cancelBookingHandler(req, res, next) {
  try {
    const booking = await cancelPendingBooking(req.params.id, req.user);
    return sendSuccess(res, {
      message: 'Pending booking cancelled and inventory released',
      data: { booking },
    });
  } catch (err) {
    return next(err);
  }
}
