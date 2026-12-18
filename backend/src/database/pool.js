import pg from 'pg';
import { buildDatabaseConfig } from '../config/database.js';

const { Pool, types } = pg;

// Keep BIGINT (OID 20) as string from pg to preserve full 64-bit precision in JS.
// Callers convert to BigInt via money.js helpers when performing arithmetic.
types.setTypeParser(20, (val) => val);

let poolInstance = null;

export function getPool() {
  if (!poolInstance) {
    poolInstance = new Pool(buildDatabaseConfig());
    poolInstance.on('error', (err) => {
      console.error('Unexpected PostgreSQL pool error:', err.message);
    });
  }
  return poolInstance;
}

export async function query(text, params = []) {
  return getPool().query(text, params);
}

export async function withTransaction(callback) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function checkDatabaseConnection() {
  const result = await query('SELECT 1 AS ok');
  return result.rows[0]?.ok === 1;
}

export async function closePool() {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}
