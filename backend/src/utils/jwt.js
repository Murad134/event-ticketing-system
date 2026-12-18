import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export function signAccessToken({ userId, role, email }) {
  const jti = crypto.randomUUID();
  const token = jwt.sign(
    {
      sub: userId,
      role,
      email,
      jti,
    },
    env.JWT_SECRET,
    {
      expiresIn: env.JWT_EXPIRES_IN,
    },
  );

  return { token, jti };
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_SECRET);
}
