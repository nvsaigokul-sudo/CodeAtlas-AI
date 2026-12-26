import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError, ERROR_CODES } from '@codeatlas/shared';
import { logger } from '../config/logger.js';

export function errorHandlerMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = req.requestId ?? 'req_unknown';

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
        requestId,
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: ERROR_CODES.VALIDATION_FAILED,
        message: 'Request validation failed.',
        details: err.issues.map((i) => ({
          field: i.path.join('.'),
          message: i.message,
        })),
        requestId,
      },
    });
    return;
  }

  if (process.env.NODE_ENV === 'test') {
    console.error('[TEST UNHANDLED API ERROR]', req.method, req.path, err);
  }
  logger.error({ err, requestId, path: req.path }, 'Unhandled API error');

  res.status(500).json({
    error: {
      code: ERROR_CODES.INTERNAL,
      message: 'An unexpected internal error occurred.',
      details: [],
      requestId,
    },
  });
}
