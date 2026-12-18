import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.js';
import { getEventSummaryReportHandler } from '../modules/reports/reports.controller.js';
import { eventIdParamSchema } from '../validators/event.validator.js';

const router = Router();

/**
 * @openapi
 * /reports/events/{id}/summary:
 *   get:
 *     tags: [Reports]
 *     summary: Get ticket sales and net organizer earnings report for an event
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
 *         description: Sales and earnings summary
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Event not found
 */
router.get(
  '/events/:id/summary',
  authenticate,
  authorize('ORGANIZER', 'ADMIN'),
  validate({ params: eventIdParamSchema }),
  getEventSummaryReportHandler,
);

export default router;
