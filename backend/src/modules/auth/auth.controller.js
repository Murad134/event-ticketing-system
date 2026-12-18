import { sendCreated, sendSuccess } from '../../utils/response.js';
import {
  getCurrentUser,
  loginUser,
  logoutUser,
  registerUser,
} from './auth.service.js';

export async function registerHandler(req, res, next) {
  try {
    const result = await registerUser(req.body);
    return sendCreated(res, {
      message: 'Account registered successfully',
      data: result,
    });
  } catch (err) {
    return next(err);
  }
}

export async function loginHandler(req, res, next) {
  try {
    const result = await loginUser(req.body);
    return sendSuccess(res, {
      message: 'Login successful',
      data: result,
    });
  } catch (err) {
    return next(err);
  }
}

export async function logoutHandler(req, res, next) {
  try {
    await logoutUser({
      jti: req.auth.jti,
      userId: req.user.id,
      exp: req.auth.exp,
    });
    return sendSuccess(res, {
      message: 'Logged out successfully',
      data: null,
    });
  } catch (err) {
    return next(err);
  }
}

export async function meHandler(req, res, next) {
  try {
    const user = await getCurrentUser(req.user.id);
    return sendSuccess(res, {
      message: 'Current user fetched',
      data: { user },
    });
  } catch (err) {
    return next(err);
  }
}
