import { Router } from 'express';
import { authenticate, authorize, optionalAuthenticate } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.js';
import {
  cancelEventHandler,
  completeEventHandler,
  createEventHandler,
  getEventHandler,
  listAdminEventsHandler,
  listMyEventsHandler,
  listPublishedEventsHandler,
  publishEventHandler,
  updateEventHandler,
} from '../modules/events/events.controller.js';
import {
  createEventSchema,
  eventIdParamSchema,
  listManagedEventsQuerySchema,
  listPublishedEventsQuerySchema,
  updateEventSchema,
} from '../validators/event.validator.js';
import ticketTypesRoutes from './ticketTypes.routes.js';

const router = Router();

/**
 * @openapi
 * /events:
 *   get:
 *     tags: [Events]
 *     summary: Browse, search, and filter published events
 *     parameters:
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *       - in: query
 *         name: venue
 *         schema:
 *           type: string
 *       - in: query
 *         name: tierType
 *         schema:
 *           type: string
 *           enum: [VIP, REGULAR]
 *       - in: query
 *         name: fromDate
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: toDate
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: minPricePaisa
 *         schema:
 *           type: string
 *       - in: query
 *         name: maxPricePaisa
 *         schema:
 *           type: string
 *       - in: query
 *         name: inStock
 *         schema:
 *           type: string
 *           enum: ['true', 'false']
 *       - in: query
 *         name: sortBy
 *         schema:
 *           type: string
 *           enum: [starts_at, created_at, title]
 *       - in: query
 *         name: sortOrder
 *         schema:
 *           type: string
 *           enum: [asc, desc]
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
 *         description: Paginated list of published events
 */
router.get('/', validate({ query: listPublishedEventsQuerySchema }), listPublishedEventsHandler);

/**
 * @openapi
 * /events/my:
 *   get:
 *     tags: [Events]
 *     summary: List events owned by the authenticated organizer
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [DRAFT, PUBLISHED, CANCELLED, COMPLETED]
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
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
 *         description: Organizer events fetched
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
router.get(
  '/my',
  authenticate,
  authorize('ORGANIZER', 'ADMIN'),
  validate({ query: listManagedEventsQuerySchema }),
  listMyEventsHandler,
);

/**
 * @openapi
 * /events/admin/all:
 *   get:
 *     tags: [Events]
 *     summary: List all events across all organizers (Admin only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [DRAFT, PUBLISHED, CANCELLED, COMPLETED]
 *       - in: query
 *         name: organizerId
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: All events fetched
 *       403:
 *         description: Admin role required
 */
router.get(
  '/admin/all',
  authenticate,
  authorize('ADMIN'),
  validate({ query: listManagedEventsQuerySchema }),
  listAdminEventsHandler,
);

/**
 * @openapi
 * /events:
 *   post:
 *     tags: [Events]
 *     summary: Create a new DRAFT event
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreateEventInput'
 *     responses:
 *       201:
 *         description: Event created in DRAFT status
 *       400:
 *         description: Validation error
 *       403:
 *         description: Organizer or Admin role required
 */
router.post(
  '/',
  authenticate,
  authorize('ORGANIZER', 'ADMIN'),
  validate({ body: createEventSchema }),
  createEventHandler,
);

/**
 * @openapi
 * /events/{id}:
 *   get:
 *     tags: [Events]
 *     summary: Get event details and ticket types
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Event details
 *       404:
 *         description: Event not found or unpublished
 */
router.get('/:id', optionalAuthenticate, validate({ params: eventIdParamSchema }), getEventHandler);

/**
 * @openapi
 * /events/{id}:
 *   patch:
 *     tags: [Events]
 *     summary: Update an event (owner Organizer or Admin)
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
 *             $ref: '#/components/schemas/UpdateEventInput'
 *     responses:
 *       200:
 *         description: Event updated
 *       403:
 *         description: Forbidden
 *       409:
 *         description: Event is CANCELLED or COMPLETED
 *       422:
 *         description: Capacity conflict with ticket types
 */
router.patch(
  '/:id',
  authenticate,
  authorize('ORGANIZER', 'ADMIN'),
  validate({ params: eventIdParamSchema, body: updateEventSchema }),
  updateEventHandler,
);

/**
 * @openapi
 * /events/{id}/publish:
 *   post:
 *     tags: [Events]
 *     summary: Publish a DRAFT event (requires at least one ticket type)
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
 *         description: Event published
 *       409:
 *         description: Invalid status transition
 *       422:
 *         description: Missing ticket types or event in past
 */
router.post(
  '/:id/publish',
  authenticate,
  authorize('ORGANIZER', 'ADMIN'),
  validate({ params: eventIdParamSchema }),
  publishEventHandler,
);

/**
 * @openapi
 * /events/{id}/cancel:
 *   post:
 *     tags: [Events]
 *     summary: Cancel a DRAFT or PUBLISHED event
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
 *         description: Event cancelled
 *       409:
 *         description: Invalid status transition
 */
router.post(
  '/:id/cancel',
  authenticate,
  authorize('ORGANIZER', 'ADMIN'),
  validate({ params: eventIdParamSchema }),
  cancelEventHandler,
);

/**
 * @openapi
 * /events/{id}/complete:
 *   post:
 *     tags: [Events]
 *     summary: Mark a PUBLISHED event as COMPLETED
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
 *         description: Event completed
 *       409:
 *         description: Invalid status transition
 */
router.post(
  '/:id/complete',
  authenticate,
  authorize('ORGANIZER', 'ADMIN'),
  validate({ params: eventIdParamSchema }),
  completeEventHandler,
);

router.use('/:eventId/ticket-types', ticketTypesRoutes);

export default router;
