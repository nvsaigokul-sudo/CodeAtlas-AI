import mongoose from 'mongoose';
import { createAiProvider, NullProvider } from '@codeatlas/ai';
import { getAllowedOrigins, loadEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { ensureAllIndexes } from './models/index.js';
import { createApp } from './app.js';
import { startInProcessWorker, stopInProcessWorker } from './jobs/queue.js';

async function connectMongoWithRetry(uri: string, maxAttempts = 3): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await mongoose.connect(uri, {
        maxPoolSize: 20,
        serverSelectionTimeoutMS: 10_000,
        socketTimeoutMS: 45_000,
        heartbeatFrequencyMS: 10_000,
        family: 4,
      });
      return;
    } catch (err) {
      lastError = err;
      const errName = err instanceof Error ? err.name : 'MongoError';
      const errMsg = err instanceof Error ? err.message : String(err);
      logger.warn({ attempt, maxAttempts, errName, errMsg }, 'MongoDB connection attempt failed');
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
    }
  }
  throw lastError;
}

async function main() {
  const env = loadEnv();

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB connection lost; waiting for driver reconnect');
  });
  mongoose.connection.on('reconnected', () => {
    logger.info('MongoDB connection restored');
  });
  mongoose.connection.on('error', (err) => {
    logger.error({ errName: err?.name, errMsg: err?.message }, 'MongoDB runtime connection error');
  });

  await connectMongoWithRetry(env.MONGODB_URI);
  logger.info('Connected to MongoDB');

  await ensureAllIndexes();
  logger.info('Database indexes verified');

  const allowedOrigins = Array.from(getAllowedOrigins(env));
  if (env.NODE_ENV === 'production' && env.APP_ORIGIN.includes('localhost')) {
    logger.warn(
      { appOrigin: env.APP_ORIGIN, allowedOrigins },
      'APP_ORIGIN is set to localhost in production; configure APP_ORIGIN to your public HTTPS URL',
    );
  }

  const startupAiProvider = createAiProvider({
    provider: env.AI_PROVIDER,
    nodeEnv: env.NODE_ENV,
    geminiApiKey: env.GEMINI_API_KEY,
    googleApiKey: env.GOOGLE_API_KEY,
    apiKey: env.AI_API_KEY,
    geminiModel: env.GEMINI_MODEL,
    model: env.AI_MODEL,
    ollamaBaseUrl: env.OLLAMA_BASE_URL,
    ollamaModel: env.OLLAMA_MODEL,
    maxRpm: env.AI_MAX_RPM,
  });

  if (env.AI_PROVIDER !== 'null' && startupAiProvider instanceof NullProvider) {
    logger.error(
      {
        configuredProvider: env.AI_PROVIDER,
        selectedProvider: startupAiProvider.name,
        reason: startupAiProvider.unavailableReason,
      },
      'AI provider configuration error at startup — analyses will run in deterministic-only mode until fixed',
    );
  }

  const app = createApp();
  const server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info(
      {
        port: env.PORT,
        host: '0.0.0.0',
        env: env.NODE_ENV,
        appOrigin: env.APP_ORIGIN,
        allowedOrigins,
        googleOAuthConfigured: Boolean(env.GOOGLE_CLIENT_ID),
        githubTokenConfigured: Boolean(env.GITHUB_TOKEN),
        configuredAiProvider: env.AI_PROVIDER,
        activeAiProvider: startupAiProvider.name,
        activeAiModel: startupAiProvider.modelName,
        geminiApiKeyConfigured: Boolean(env.GEMINI_API_KEY || env.GOOGLE_API_KEY || env.AI_API_KEY),
      },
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
