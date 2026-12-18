import { findActiveUserAndRevocationStatus } from '../modules/auth/auth.repo.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';
import { verifyAccessToken } from '../utils/jwt.js';

export async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing or malformed Authorization header');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new UnauthorizedError('Authentication token is required');
    }

    const payload = verifyAccessToken(token);
    if (!payload?.sub || !payload?.jti) {
      throw new UnauthorizedError('Invalid token payload', 'INVALID_TOKEN');
    }

    const row = await findActiveUserAndRevocationStatus({
      userId: payload.sub,
      jti: payload.jti,
    });
    if (!row) {
      throw new UnauthorizedError('User account no longer exists', 'USER_NOT_FOUND');
    }
    if (row.is_revoked) {
      throw new UnauthorizedError('Token has been revoked', 'TOKEN_REVOKED');
    }

    const { is_revoked: _ignored, ...user } = row;
    req.user = user;
    req.auth = {
      jti: payload.jti,
      exp: payload.exp,
    };

    return next();
  } catch (err) {
    return next(err);
  }
}

export function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new ForbiddenError(`Role ${req.user.role} is not permitted to access this resource`),
      );
    }

    return next();
  };
}

export async function optionalAuthenticate(req, _res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return next();
  }
  return authenticate(req, _res, next);
}
