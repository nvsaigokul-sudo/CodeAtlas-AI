import type { Request, Response, NextFunction } from 'express';
import { AppError, ERROR_CODES } from '@codeatlas/shared';

interface WindowCounter {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  keyFn?: (req: Request) => string;
  message?: string;
}) {
  const buckets = new Map<string, WindowCounter>();

  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    const key = options.keyFn ? options.keyFn(req) : (req.ip ?? 'unknown');
    const now = Date.now();
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      next(
        new AppError(
          ERROR_CODES.RATE_LIMITED,
          options.message ?? 'Too many requests. Please try again later.',
        ),
      );
      return;
    }

    existing.count++;
    next();
  };

  return Object.assign(middleware, {
    reset: () => buckets.clear(),
  });
}
