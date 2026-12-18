import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.js';
import {
  cancelBookingHandler,
  createBookingHandler,
  getBookingHandler,
  getMyBookingsHandler,
} from '../modules/bookings/bookings.controller.js';
import {
  payBookingHandler,
  refundBookingHandler,
} from '../modules/payments/payments.controller.js';
import {
  bookingIdParamSchema,
  createBookingSchema,
  listMyBookingsQuerySchema,
} from '../validators/booking.validator.js';
import {
  bookingActionParamSchema,
  payBookingSchema,
  refundBookingSchema,
} from '../validators/payment.validator.js';

const router = Router();

/**
 * @openapi
 * /bookings:
 *   post:
 *     tags: [Bookings]
 *     summary: Atomically reserve one or more ticket types (10-minute TTL)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: header
 *         name: Idempotency-Key
 *         required: false
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreateBookingInput'
 *     responses:
 *       201:
 *         description: Booking reserved in PENDING status
 *       200:
 *         description: Idempotent replay returning existing booking
 *       409:
 *         description: Insufficient inventory or promo global limit reached
 *       422:
 *         description: Promo expired, inactive, or user limit reached
 */
router.post('/', authenticate, validate({ body: createBookingSchema }), createBookingHandler);

/**
 * @openapi
 * /bookings/my:
 *   get:
 *     tags: [Bookings]
 *     summary: Get authenticated customer's booking history
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [PENDING, CONFIRMED, EXPIRED, CANCELLED, REFUNDED]
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Booking history fetched
 */
router.get('/my', authenticate, validate({ query: listMyBookingsQuerySchema }), getMyBookingsHandler);

/**
 * @openapi
 * /bookings/{id}:
 *   get:
 *     tags: [Bookings]
 *     summary: Get booking details (owner or admin)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Booking details fetched
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Booking not found
 */
router.get('/:id', authenticate, validate({ params: bookingIdParamSchema }), getBookingHandler);

/**
 * @openapi
 * /bookings/{id}/cancel:
 *   post:
 *     tags: [Bookings]
 *     summary: Cancel a PENDING booking and release reserved inventory and promo usage
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Booking cancelled
 *       409:
 *         description: Booking not PENDING or already expired
 */
router.post(
  '/:id/cancel',
  authenticate,
  validate({ params: bookingIdParamSchema }),
  cancelBookingHandler,
);

/**
 * @openapi
 * /bookings/{id}/pay:
 *   post:
 *     tags: [Payments & Refunds]
 *     summary: Simulate payment for an active PENDING booking and confirm seats
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: header
 *         name: Idempotency-Key
 *         required: false
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               idempotencyKey:
 *                 type: string
 *               paymentMethod:
 *                 type: string
 *                 enum: [CARD, WALLET, BANK_TRANSFER]
 *     responses:
 *       200:
 *         description: Payment succeeded and booking confirmed
 *       409:
 *         description: Booking expired, already paid, or event unavailable
 */
router.post(
  '/:id/pay',
  authenticate,
  validate({ params: bookingActionParamSchema, body: payBookingSchema }),
  payBookingHandler,
);

/**
 * @openapi
 * /bookings/{id}/refund:
 *   post:
 *     tags: [Payments & Refunds]
 *     summary: Refund a CONFIRMED booking based on time-window / cancelled-event policy
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: header
 *         name: Idempotency-Key
 *         required: false
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               idempotencyKey:
 *                 type: string
 *               reason:
 *                 type: string
 *                 enum: [CUSTOMER_REQUEST, ADMIN_OVERRIDE]
 *     responses:
 *       200:
 *         description: Refund processed
 *       409:
 *         description: Already refunded or booking not CONFIRMED
 *       422:
 *         description: Refund window closed (<24h before event)
 */
router.post(
  '/:id/refund',
  authenticate,
  validate({ params: bookingActionParamSchema, body: refundBookingSchema }),
  refundBookingHandler,
);

export default router;
