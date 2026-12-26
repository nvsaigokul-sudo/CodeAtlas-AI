import type { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { AppError, ERROR_CODES } from '@codeatlas/shared';
import { getAllowedOrigins, getEnv } from '../config/env.js';
import { AnalysisModel, SessionModel, UserModel, type AnalysisDoc } from '../models/index.js';
import { generateRandomToken, sha256Hex, timingSafeEqualHex } from '../auth/tokens.js';

export interface ActiveSession {
  id: mongoose.Types.ObjectId;
  isGuest: boolean;
  userId: mongoose.Types.ObjectId | null;
  csrfHash: string;
  googleNonce: string | null;
  expiresAt: Date;
  user?: {
    id: mongoose.Types.ObjectId;
    name: string;
    email: string;
    emailVerified: boolean;
    hasPassword: boolean;
    hasGoogle: boolean;
  };
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      sessionData?: ActiveSession;
    }
  }
}

export function getSessionCookieName(): string {
  return getEnv().NODE_ENV === 'production' ? '__Host-sid' : 'sid';
}

export function setSessionCookie(res: Response, rawToken: string, expiresAt: Date): void {
  const env = getEnv();
  const isProd = env.NODE_ENV === 'production';
  res.cookie(getSessionCookieName(), rawToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: Response): void {
  const isProd = getEnv().NODE_ENV === 'production';
  res.clearCookie(getSessionCookieName(), {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
  });
}

export async function createSessionRecord(options: {
  isGuest: boolean;
  userId?: mongoose.Types.ObjectId | null;
  ttlMs: number;
}) {
  const rawToken = generateRandomToken(32);
  const csrfToken = generateRandomToken(24);
  const googleNonce = generateRandomToken(16);
  const expiresAt = new Date(Date.now() + options.ttlMs);

  const doc = await SessionModel.create({
    tokenHash: sha256Hex(rawToken),
    userId: options.userId ?? null,
    isGuest: options.isGuest,
    csrfHash: sha256Hex(csrfToken),
    googleNonce,
    expiresAt,
    lastSeenAt: new Date(),
  });

  return { doc, rawToken, csrfToken, googleNonce, expiresAt };
}

/**
 * Loads the active session from HttpOnly cookie and enforces expiresAt at API layer (AC-08).
 */
export async function loadSessionMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const cookieName = getSessionCookieName();
    const rawToken = req.cookies?.[cookieName] as string | undefined;
    if (!rawToken || typeof rawToken !== 'string') {
      next();
      return;
    }

    const tokenHash = sha256Hex(rawToken);
    const session = await SessionModel.findOne({ tokenHash }).lean();
    if (!session) {
      next();
      return;
    }

    // AC-08: Explicit expiry check because MongoDB TTL sweeps are asynchronous
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      await SessionModel.deleteOne({ _id: session._id });
      next();
      return;
    }

    let userInfo: ActiveSession['user'] | undefined;
    if (!session.isGuest && session.userId) {
      const user = await UserModel.findById(session.userId).lean();
      if (!user) {
        await SessionModel.deleteOne({ _id: session._id });
        next();
        return;
      }
      userInfo = {
        id: user._id as mongoose.Types.ObjectId,
        name: user.name,
        email: user.email,
        emailVerified: Boolean(user.emailVerifiedAt),
        hasPassword: Boolean(user.passwordHash),
        hasGoogle: Boolean(user.googleSub),
      };
    }

    req.sessionData = {
      id: session._id as mongoose.Types.ObjectId,
      isGuest: session.isGuest,
      userId: (session.userId as mongoose.Types.ObjectId | null) ?? null,
      csrfHash: session.csrfHash,
      googleNonce: session.googleNonce ?? null,
      expiresAt: new Date(session.expiresAt),
      ...(userInfo ? { user: userInfo } : {}),
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireOriginCheck(req: Request, _res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  const env = getEnv();
  const origin = req.headers.origin;
  if (origin) {
    let normalizedOrigin = '';
    try {
      normalizedOrigin = new URL(origin).origin;
    } catch {
      next(
        new AppError(
          ERROR_CODES.CSRF_FAILED,
          'Origin header does not match allowed application origin.',
        ),
      );
      return;
    }

    const allowed = getAllowedOrigins(env);
    if (!allowed.has(normalizedOrigin)) {
      next(
        new AppError(
          ERROR_CODES.CSRF_FAILED,
          'Origin header does not match allowed application origin.',
        ),
      );
      return;
    }
  }
  next();
}

export function requireCsrfToken(req: Request, _res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  // Guest bootstrap POST /sessions/guest is exempt from CSRF token (still protected by Origin + rate limit)
  if (req.path === '/sessions/guest' && method === 'POST') {
    next();
    return;
  }
  // Public auth endpoints that may be called before a session exists (still protected by Origin + rate limit)
  if (
    !req.sessionData &&
    [
      '/auth/register',
      '/auth/login',
      '/auth/verify-email',
      '/auth/password/forgot',
      '/auth/password/reset',
    ].includes(req.path)
  ) {
    next();
    return;
  }

  if (!req.sessionData) {
    next(new AppError(ERROR_CODES.AUTH_REQUIRED, 'Active session required.'));
    return;
  }

  const headerToken = req.headers['x-csrf-token'];
  if (typeof headerToken !== 'string' || !headerToken) {
    next(new AppError(ERROR_CODES.CSRF_FAILED, 'Missing X-CSRF-Token header.'));
    return;
  }

  const providedHash = sha256Hex(headerToken);
  if (!timingSafeEqualHex(providedHash, req.sessionData.csrfHash)) {
    next(new AppError(ERROR_CODES.CSRF_FAILED, 'Invalid X-CSRF-Token header.'));
    return;
  }

  next();
}

export function requireSession(req: Request, _res: Response, next: NextFunction): void {
  if (!req.sessionData) {
    next(new AppError(ERROR_CODES.AUTH_REQUIRED, 'Active session required.'));
    return;
  }
  next();
}

export function requireUser(req: Request, _res: Response, next: NextFunction): void {
  if (!req.sessionData || req.sessionData.isGuest || !req.sessionData.user) {
    next(new AppError(ERROR_CODES.AUTH_REQUIRED, 'Authentication required.'));
    return;
  }
  next();
}

export function getOwnerFromSession(session: ActiveSession): {
  type: 'user' | 'guest';
  id: mongoose.Types.ObjectId;
} {
  if (!session.isGuest && session.userId) {
    return { type: 'user', id: session.userId };
  }
  return { type: 'guest', id: session.id };
}

/**
 * Single centralized ownership verification service (PRD Section 16 & 20, AC-07, AC-08).
 * Always returns 404 NOT_FOUND for unowned or expired analyses.
 */
export async function requireAnalysisOwnership(
  analysisIdRaw: string,
  session: ActiveSession | undefined,
): Promise<AnalysisDoc> {
  if (!session) {
    throw new AppError(ERROR_CODES.AUTH_REQUIRED, 'Active session required.');
  }
  if (!mongoose.Types.ObjectId.isValid(analysisIdRaw)) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 'Analysis not found.');
  }

  const analysis = await AnalysisModel.findById(analysisIdRaw);
  if (!analysis) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 'Analysis not found.');
  }

  // AC-08: API-level expiry enforcement
  if (analysis.expiresAt && new Date(analysis.expiresAt).getTime() <= Date.now()) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 'Analysis not found.');
  }

  const callerOwner = getOwnerFromSession(session);
  const owns =
    analysis.owner.type === callerOwner.type &&
    analysis.owner.id.toString() === callerOwner.id.toString();

  // AC-07: Return 404, never 403, for non-owned resources
  if (!owns) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 'Analysis not found.');
  }

  return analysis as unknown as AnalysisDoc;
}
