import { Router } from 'express';
import authRoutes from './auth.routes.js';
import bookingsRoutes from './bookings.routes.js';
import eventsRoutes from './events.routes.js';
import healthRoutes from './health.routes.js';
import promosRoutes from './promos.routes.js';
import reportsRoutes from './reports.routes.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/events', eventsRoutes);
router.use('/promos', promosRoutes);
router.use('/bookings', bookingsRoutes);
router.use('/reports', reportsRoutes);

export default router;
