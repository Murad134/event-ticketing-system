import { query } from '../../database/pool.js';

const PUBLIC_USER_COLUMNS = 'id, name, email, role, created_at, updated_at';

export async function createUser({ name, email, passwordHash, role }) {
  const result = await query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4)
     RETURNING ${PUBLIC_USER_COLUMNS}`,
    [name, email, passwordHash, role],
  );
  return result.rows[0];
}

export async function findUserById(id) {
  const result = await query(
    `SELECT ${PUBLIC_USER_COLUMNS}
     FROM users
     WHERE id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function findUserWithPasswordByEmail(email) {
  const result = await query(
    `SELECT ${PUBLIC_USER_COLUMNS}, password_hash
     FROM users
     WHERE email = $1`,
    [email],
  );
  return result.rows[0] ?? null;
}

export async function revokeToken({ jti, userId, expiresAt }) {
  await query(
    `INSERT INTO revoked_tokens (jti, user_id, expires_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (jti) DO NOTHING`,
    [jti, userId, expiresAt],
  );
}

export async function findRevokedTokenByJti(jti) {
  const result = await query(
    `SELECT jti
     FROM revoked_tokens
     WHERE jti = $1 AND expires_at > NOW()`,
    [jti],
  );
  return result.rows[0] ?? null;
}

export async function findActiveUserAndRevocationStatus({ userId, jti }) {
  const result = await query(
    `SELECT u.id, u.name, u.email, u.role, u.created_at, u.updated_at,
            EXISTS (
              SELECT 1 FROM revoked_tokens rt
              WHERE rt.jti = $2 AND rt.expires_at > NOW()
            ) AS is_revoked
     FROM users u
     WHERE u.id = $1`,
    [userId, jti],
  );
  return result.rows[0] ?? null;
}
