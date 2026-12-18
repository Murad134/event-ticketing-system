import { sendSuccess } from '../../utils/response.js';
import { payBooking, refundBooking } from './payments.service.js';

export async function payBookingHandler(req, res, next) {
  try {
    const headerKey = req.get('Idempotency-Key') ?? null;
    const result = await payBooking(req.params.id, req.user, req.body, headerKey);

    return sendSuccess(res, {
      statusCode: 200,
      message: result.idempotentReplay
        ? 'Existing payment returned for idempotency key'
        : 'Payment succeeded and booking confirmed',
      data: result,
    });
  } catch (err) {
    return next(err);
  }
}

export async function refundBookingHandler(req, res, next) {
  try {
    const headerKey = req.get('Idempotency-Key') ?? null;
    const result = await refundBooking(req.params.id, req.user, req.body, headerKey);

    return sendSuccess(res, {
      statusCode: 200,
      message: result.idempotentReplay
        ? 'Existing refund returned for idempotency key'
        : 'Refund processed successfully',
      data: result,
    });
  } catch (err) {
    return next(err);
  }
}
