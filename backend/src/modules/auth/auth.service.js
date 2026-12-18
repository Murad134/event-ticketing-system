import bcrypt from 'bcrypt';
import { env } from '../../config/env.js';
import { ConflictError, UnauthorizedError } from '../../utils/errors.js';
import { signAccessToken } from '../../utils/jwt.js';
import {
  createUser,
  findUserById,
  findUserWithPasswordByEmail,
  revokeToken,
} from './auth.repo.js';

export async function registerUser({ name, email, password, role }) {
  const existing = await findUserWithPasswordByEmail(email);
  if (existing) {
    throw new ConflictError('An account with this email already exists', 'EMAIL_TAKEN');
  }

  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
  const user = await createUser({ name, email, passwordHash, role });
  const { token } = signAccessToken({
    userId: user.id,
    role: user.role,
    email: user.email,
  });

  return { user, token };
}

export async function loginUser({ email, password }) {
  const userRecord = await findUserWithPasswordByEmail(email);
  if (!userRecord) {
    throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const isValid = await bcrypt.compare(password, userRecord.password_hash);
  if (!isValid) {
    throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const { password_hash: _ignored, ...user } = userRecord;
  const { token } = signAccessToken({
    userId: user.id,
    role: user.role,
    email: user.email,
  });

  return { user, token };
}

export async function logoutUser({ jti, userId, exp }) {
  const expiresAt = exp
    ? new Date(exp * 1000).toISOString()
    : new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  await revokeToken({ jti, userId, expiresAt });
}

export async function getCurrentUser(userId) {
  const user = await findUserById(userId);
  if (!user) {
    throw new UnauthorizedError('User account not found', 'USER_NOT_FOUND');
  }
  return user;
}
