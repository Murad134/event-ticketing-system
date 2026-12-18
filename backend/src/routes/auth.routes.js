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

router.post('/register', validate({ body: registerSchema }), registerHandler);
router.post('/login', validate({ body: loginSchema }), loginHandler);
router.post('/logout', authenticate, logoutHandler);
router.get('/me', authenticate, meHandler);

// Role verification endpoints useful for RBAC checks and testing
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
