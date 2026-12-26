import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import { AppError, ERROR_CODES } from '@codeatlas/shared';
import { requestIdMiddleware } from './middleware/requestId.js';
import { devCorsMiddleware, securityHeadersMiddleware } from './middleware/security.js';
import {
  loadSessionMiddleware,
  requireCsrfToken,
  requireOriginCheck,
} from './middleware/session.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { errorHandlerMiddleware } from './middleware/errorHandler.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createAnalysisRouter } from './routes/analysisRoutes.js';
import { createImprovementAndHistoryRouter } from './routes/improvementRoutes.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  // Enforce Mongoose filter sanitization (Section 20 NoSQL injection defense)
  mongoose.set('sanitizeFilter', true);

  app.use(requestIdMiddleware);
  app.use(securityHeadersMiddleware());
  app.use(devCorsMiddleware);
  app.use(express.json({ limit: '512kb' }));
  app.use(cookieParser());

  // Health & readiness endpoints (PRD 16.5 & Section 28)
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'codeatlas-api', time: new Date().toISOString() });
  });

  app.get('/ready', (_req, res) => {
    if (mongoose.connection.readyState !== 1) {
      res.status(503).json({ status: 'unavailable', database: 'disconnected' });
      return;
    }
    res.json({ status: 'ready', database: 'connected' });
  });

  const apiRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 2000 : 300,
    keyFn: (req) => req.sessionData?.id.toString() ?? req.ip ?? 'anon',
  });

  const api = express.Router();
  api.use((_req, _res, next) => {
    if (mongoose.connection.readyState !== 1) {
      next(new AppError(ERROR_CODES.CAPACITY_REACHED, 'Database unavailable.'));
      return;
    }
    next();
  });
  api.use(loadSessionMiddleware);
  api.use(apiRateLimiter);
  api.use(requireOriginCheck);
  api.use(requireCsrfToken);

  api.use(createAuthRouter());
  api.use(createAnalysisRouter());
  api.use(createImprovementAndHistoryRouter());

  app.use('/api/v1', api);

  // Single-origin production SPA serving (PRD D9)
  const webDistDir = path.resolve(import.meta.dirname, '../../web/dist');
  if (fs.existsSync(webDistDir)) {
    app.use(express.static(webDistDir));
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(webDistDir, 'index.html'));
    });
  }

  app.use((req, _res, next) => {
    next(new AppError(ERROR_CODES.NOT_FOUND, `Route ${req.method} ${req.path} not found.`));
  });

  app.use(errorHandlerMiddleware);
  return app;
}
