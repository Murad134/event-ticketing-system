import app from './app.js';
import { env } from './config/env.js';
import { checkDatabaseConnection, closePool } from './database/pool.js';

async function startServer() {
  await checkDatabaseConnection();
  console.info('PostgreSQL connection verified.');

  const server = app.listen(env.PORT, () => {
    console.info(`Event Ticketing API listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = async (signal) => {
    console.info(`Received ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch(async (err) => {
  console.error('Failed to start server:', err.message);
  await closePool();
  process.exit(1);
});
