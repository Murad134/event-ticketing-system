import { checkDatabaseConnection, closePool } from '../database/pool.js';
import { startBackgroundJobs, stopBackgroundJobs } from './scheduler.js';

async function startStandaloneWorker() {
  await checkDatabaseConnection();
  console.info('Expiration worker connected to PostgreSQL.');

  startBackgroundJobs();

  const shutdown = async (signal) => {
    console.info(`Worker received ${signal}. Shutting down...`);
    stopBackgroundJobs();
    await closePool();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startStandaloneWorker().catch(async (err) => {
  console.error('Expiration worker failed to start:', err.message);
  await closePool();
  process.exit(1);
});
