import { Router } from 'express';
import { checkDatabaseConnection } from '../database/pool.js';
import { sendSuccess } from '../utils/response.js';

const router = Router();

/**
 * @openapi
 * /health:
 *   get:
 *     tags: [System]
 *     summary: Verify API and PostgreSQL database connectivity
 *     responses:
 *       200:
 *         description: Service and database are healthy
 */
router.get('/', async (_req, res, next) => {
  try {
    const dbOk = await checkDatabaseConnection();
    return sendSuccess(res, {
      message: 'Service is healthy',
      data: {
        status: 'ok',
        database: dbOk ? 'connected' : 'disconnected',
        uptimeSeconds: Math.floor(process.uptime()),
      },
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
