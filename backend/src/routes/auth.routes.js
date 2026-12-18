import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.js';
import {
  loginHandler,
  logoutHandler,
  meHandler,
  registerHandler,
} from '../modules/auth/auth.controller.js';
import { sendSuccess } from '../utils/response.js';
import { loginSchema, registerSchema } from '../validators/auth.validator.js';

const router = Router();

/**
 * @openapi
 * /auth/register:
 *   post:
 *     tags: [Auth]
 *     summary: Register a new CUSTOMER or ORGANIZER account
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, email, password]
 *             properties:
 *               name:
 *                 type: string
 *                 example: Amina Rahman
 *               email:
 *                 type: string
 *                 format: email
 *                 example: amina@example.com
 *               password:
 *                 type: string
 *                 minLength: 8
 *                 example: Password123!
 *               role:
 *                 type: string
 *                 enum: [CUSTOMER, ORGANIZER]
 *                 default: CUSTOMER
 *     responses:
 *       201:
 *         description: Account registered and JWT returned
 *       409:
 *         description: Email already exists
 */
router.post('/register', validate({ body: registerSchema }), registerHandler);

/**
 * @openapi
 * /auth/login:
 *   post:
 *     tags: [Auth]
 *     summary: Authenticate user and issue JWT
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *     responses:
 *       200:
 *         description: Authenticated successfully
 *       401:
 *         description: Invalid credentials
 */
router.post('/login', validate({ body: loginSchema }), loginHandler);

/**
 * @openapi
 * /auth/logout:
 *   post:
 *     tags: [Auth]
 *     summary: Revoke current JWT access token
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Logged out and token revoked
 */
router.post('/logout', authenticate, logoutHandler);

/**
 * @openapi
 * /auth/me:
 *   get:
 *     tags: [Auth]
 *     summary: Get currently authenticated user profile
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User profile returned
 *       401:
 *         description: Missing, invalid, or revoked token
 */
router.get('/me', authenticate, meHandler);

router.get('/organizer-check', authenticate, authorize('ORGANIZER', 'ADMIN'), (req, res) =>
  sendSuccess(res, {
    message: 'Organizer access granted',
    data: { role: req.user.role },
  }),
);

router.get('/admin-check', authenticate, authorize('ADMIN'), (req, res) =>
  sendSuccess(res, {
    message: 'Admin access granted',
    data: { role: req.user.role },
  }),
);

export default router;
