import cron from 'node-cron';
import { runExpirationSweep } from './expirationWorker.js';

let expirationTask = null;
let isRunning = false;

export function startBackgroundJobs({ cronExpression = '*/30 * * * * *', logger = console } = {}) {
  if (expirationTask) {
    return expirationTask;
  }

  // Immediate recovery sweep on startup for any bookings that expired while offline
  runExpirationSweep({ logger }).catch((err) => {
    logger.error('Initial expiration sweep failed:', err.message);
  });

  expirationTask = cron.schedule(cronExpression, async () => {
    if (isRunning) {
      return;
    }
    isRunning = true;
    try {
      await runExpirationSweep({ logger });
    } catch (err) {
      logger.error('Scheduled expiration sweep failed:', err.message);
    } finally {
      isRunning = false;
    }
  });

  logger.info(`Background expiration cron scheduled (${cronExpression}).`);
  return expirationTask;
}

export function stopBackgroundJobs() {
  if (expirationTask) {
    expirationTask.stop();
    expirationTask = null;
  }
}
