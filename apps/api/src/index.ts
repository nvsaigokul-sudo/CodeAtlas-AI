import mongoose from 'mongoose';
import { loadEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { ensureAllIndexes } from './models/index.js';
import { createApp } from './app.js';
import { startInProcessWorker, stopInProcessWorker } from './jobs/queue.js';

async function main() {
  const env = loadEnv();

  await mongoose.connect(env.MONGODB_URI, {
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 10_000,
  });
  logger.info('Connected to MongoDB');

  await ensureAllIndexes();
  logger.info('Database indexes verified');

  const app = createApp();
  const server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info(
      { port: env.PORT, host: '0.0.0.0', env: env.NODE_ENV },
      'CodeAtlas AI API listening',
    );
  });

  startInProcessWorker();

  const shutdown = async () => {
    logger.info('Shutting down gracefully...');
    stopInProcessWorker();
    server.close();
    await mongoose.disconnect();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start CodeAtlas AI API');
  process.exit(1);
});
