import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.js';
import {
  createPromoHandler,
  listPromosHandler,
  updatePromoStatusHandler,
  validatePromoHandler,
} from '../modules/promos/promos.controller.js';
import {
  createPromoSchema,
  listPromosQuerySchema,
  promoIdParamSchema,
  updatePromoStatusSchema,
  validatePromoSchema,
} from '../validators/promo.validator.js';

const router = Router();

/**
 * @openapi
 * /promos:
 *   post:
 *     tags: [Promo Codes]
 *     summary: Create a promo code (event-scoped for Organizer, global or scoped for Admin)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreatePromoInput'
 *     responses:
 *       201:
 *         description: Promo code created
 *       409:
 *         description: Duplicate promo code
 */
router.post(
  '/',
  authenticate,
  authorize('ORGANIZER', 'ADMIN'),
  validate({ body: createPromoSchema }),
  createPromoHandler,
);

/**
 * @openapi
 * /promos:
 *   get:
 *     tags: [Promo Codes]
 *     summary: List promo codes managed by the current organizer or admin
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Promo codes fetched
 */
router.get(
  '/',
  authenticate,
  authorize('ORGANIZER', 'ADMIN'),
  validate({ query: listPromosQuerySchema }),
  listPromosHandler,
);

/**
 * @openapi
 * /promos/validate:
 *   post:
 *     tags: [Promo Codes]
 *     summary: Preview and validate a promo code against an event and subtotal
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [eventId, code, subtotalPaisa]
 *             properties:
 *               eventId:
 *                 type: string
 *                 format: uuid
 *               code:
 *                 type: string
 *               subtotalPaisa:
 *                 type: string
 *     responses:
 *       200:
 *         description: Promo code is valid
 *       422:
 *         description: Promo ineligible or expired
 */
router.post('/validate', authenticate, validate({ body: validatePromoSchema }), validatePromoHandler);

/**
 * @openapi
 * /promos/{id}/status:
 *   patch:
 *     tags: [Promo Codes]
 *     summary: Activate or deactivate a promo code
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [isActive]
 *             properties:
 *               isActive:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Promo status updated
 */
router.patch(
  '/:id/status',
  authenticate,
  authorize('ORGANIZER', 'ADMIN'),
  validate({ params: promoIdParamSchema, body: updatePromoStatusSchema }),
  updatePromoStatusHandler,
);

export default router;
