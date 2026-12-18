import { env } from './env.js';

export function buildDatabaseConfig(environment = env) {
  const connectionString =
    environment.NODE_ENV === 'test' && environment.TEST_DATABASE_URL
      ? environment.TEST_DATABASE_URL
      : environment.DATABASE_URL;

  return {
    connectionString,
    max: environment.DB_POOL_MAX,
    idleTimeoutMillis: environment.DB_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: environment.DB_CONNECTION_TIMEOUT_MS,
    ssl: environment.DB_SSL ? { rejectUnauthorized: false } : false,
  };
}
