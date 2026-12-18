import { Router } from 'express';
import { authenticate, authorize, optionalAuthenticate } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.js';
import {
  createTicketTypeHandler,
  listTicketTypesHandler,
  updateTicketTypeHandler,
} from '../modules/ticketTypes/ticketTypes.controller.js';
import {
  createTicketTypeSchema,
  eventTicketTypeParamsSchema,
  ticketTypeIdParamsSchema,
  updateTicketTypeSchema,
} from '../validators/ticketType.validator.js';

const router = Router({ mergeParams: true });

/**
 * @openapi
 * /events/{eventId}/ticket-types:
 *   get:
 *     tags: [Ticket Types]
 *     summary: List ticket types for an event
 *     description: Returns VIP and Regular ticket tiers with live available_quantity. Unpublished events are visible only to the owning organizer or an admin.
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Ticket types retrieved
 *       404:
 *         description: Event not found
 */
router.get(
  '/',
  optionalAuthenticate,
  validate({ params: eventTicketTypeParamsSchema }),
  listTicketTypesHandler,
);

/**
 * @openapi
 * /events/{eventId}/ticket-types:
 *   post:
 *     tags: [Ticket Types]
 *     summary: Create a ticket type (VIP or REGULAR) for an event
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreateTicketTypeInput'
 *     responses:
 *       201:
 *         description: Ticket type created
 *       403:
 *         description: Forbidden (not event owner or admin)
 *       409:
 *         description: Duplicate tier type or immutable event status
 *       422:
 *         description: Capacity exceeds event total_capacity
 */
router.post(
  '/',
  authenticate,
  authorize('ORGANIZER', 'ADMIN'),
  validate({ params: eventTicketTypeParamsSchema, body: createTicketTypeSchema }),
  createTicketTypeHandler,
);

/**
 * @openapi
 * /events/{eventId}/ticket-types/{ticketTypeId}:
 *   patch:
 *     tags: [Ticket Types]
 *     summary: Update ticket type price, name, or capacity
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: path
 *         name: ticketTypeId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/UpdateTicketTypeInput'
 *     responses:
 *       200:
 *         description: Ticket type updated
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Event or ticket type not found
 *       422:
 *         description: Capacity below reserved+sold or exceeds event total_capacity
 */
router.patch(
  '/:ticketTypeId',
  authenticate,
  authorize('ORGANIZER', 'ADMIN'),
  validate({ params: ticketTypeIdParamsSchema, body: updateTicketTypeSchema }),
  updateTicketTypeHandler,
);

export default router;
