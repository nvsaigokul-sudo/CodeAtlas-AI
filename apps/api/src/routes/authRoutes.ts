import { Router } from 'express';
import mongoose from 'mongoose';
import {
  AppError,
  DeleteMeSchema,
  ERROR_CODES,
  ForgotPasswordSchema,
  GoogleAuthSchema,
  GoogleLinkSchema,
  LoginSchema,
  RegisterSchema,
  ResetPasswordSchema,
  UpdateMeSchema,
  VerifyEmailSchema,
} from '@codeatlas/shared';
import {
  AnalysisHistoryModel,
  AnalysisModel,
  AuthTokenModel,
  CodeChangeModel,
  deleteAnalysisCascade,
  EvidenceModel,
  ExecutionFlowModel,
  FileRelationModel,
  FindingModel,
  RecommendationModel,
  ReportModel,
  RepositoryModel,
  SearchHistoryModel,
  SessionModel,
  UserModel,
} from '../models/index.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { generateRandomToken, sha256Hex } from '../auth/tokens.js';
import { verifyGoogleIdToken } from '../auth/google.js';
import { getEmailProvider } from '../email/provider.js';
import { getEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import {
  clearSessionCookie,
  createSessionRecord,
  requireSession,
  requireUser,
  setSessionCookie,
} from '../middleware/session.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

const GUEST_TTL_MS = 24 * 60 * 60 * 1000;
const SESSION_DEFAULT_MS = 24 * 60 * 60 * 1000;
const SESSION_REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;

export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 100 : 15,
  keyFn: (req) => `${req.ip}:${(req.body?.email as string | undefined)?.toLowerCase() ?? ''}`,
  message: 'Too many authentication attempts. Please wait 15 minutes and try again.',
});

/**
 * AU-07: Transfers all analyses owned by the current guest session to the authenticated user,
 * clears expiresAt on derived collections, and populates AnalysisHistory.
 */
async function transferGuestAnalysesToUser(
  guestSessionId: mongoose.Types.ObjectId,
  userId: mongoose.Types.ObjectId,
): Promise<number> {
  const guestAnalyses = await AnalysisModel.find({
    'owner.type': 'guest',
    'owner.id': guestSessionId,
  }).lean();

  if (guestAnalyses.length === 0) return 0;

  const ids = guestAnalyses.map((a) => a._id as mongoose.Types.ObjectId);
  const inIds = mongoose.trusted({ $in: ids });
  await Promise.all([
    AnalysisModel.updateMany(
      { _id: inIds },
      { $set: { owner: { type: 'user', id: userId }, expiresAt: null } },
    ),
    FileRelationModel.updateMany({ analysisId: inIds }, { $set: { expiresAt: null } }),
    ExecutionFlowModel.updateMany({ analysisId: inIds }, { $set: { expiresAt: null } }),
    EvidenceModel.updateMany({ analysisId: inIds }, { $set: { expiresAt: null } }),
    FindingModel.updateMany({ analysisId: inIds }, { $set: { expiresAt: null } }),
    ReportModel.updateMany({ analysisId: inIds }, { $set: { expiresAt: null } }),
    RecommendationModel.updateMany({ analysisId: inIds }, { $set: { expiresAt: null } }),
    CodeChangeModel.updateMany({ analysisId: inIds }, { $set: { expiresAt: null } }),
  ]);

  for (const a of guestAnalyses) {
    const repo = await RepositoryModel.findById(a.repositoryId).lean();
    const repoFullName = repo?.fullName ?? 'unknown/repo';
    await AnalysisHistoryModel.updateOne(
      { userId, analysisId: a._id },
      {
        $setOnInsert: {
          userId,
          analysisId: a._id,
          title: repoFullName,
          repoFullName,
          searchText: repoFullName.toLowerCase(),
        },
      },
      { upsert: true },
    );
  }

  return guestAnalyses.length;
}

export function createAuthRouter(): Router {
  const router = Router();

  // GET /auth/config (public non-secret runtime auth capabilities — eliminates Docker build-arg drift)
  router.get('/auth/config', (_req, res) => {
    const env = getEnv();
    res.json({
      googleClientId: env.GOOGLE_CLIENT_ID || null,
      googleConfigured: Boolean(env.GOOGLE_CLIENT_ID),
      emailDeliveryConfigured: env.EMAIL_PROVIDER !== 'console' && Boolean(env.EMAIL_API_KEY),
    });
  });

  // POST /sessions/guest
  router.post('/sessions/guest', async (_req, res, next) => {
    try {
      const created = await createSessionRecord({
        isGuest: true,
        ttlMs: GUEST_TTL_MS,
      });
      setSessionCookie(res, created.rawToken, created.expiresAt);
      res.status(201).json({
        expiresAt: created.expiresAt.toISOString(),
        csrfToken: created.csrfToken,
        googleNonce: created.googleNonce,
        googleClientId: getEnv().GOOGLE_CLIENT_ID || null,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /sessions/current
  router.get('/sessions/current', async (req, res, next) => {
    try {
      if (!req.sessionData) {
        throw new AppError(ERROR_CODES.AUTH_REQUIRED, 'No active session.');
      }
      // Rotate CSRF token on session hydration so client always holds a valid synchronizer token
      const newCsrf = generateRandomToken(24);
      const googleNonce = req.sessionData.googleNonce ?? generateRandomToken(16);
      await SessionModel.updateOne(
        { _id: req.sessionData.id },
        { $set: { csrfHash: sha256Hex(newCsrf), googleNonce, lastSeenAt: new Date() } },
      );

      res.json({
        kind: req.sessionData.isGuest ? 'guest' : 'user',
        ...(req.sessionData.user
          ? {
              user: {
                id: req.sessionData.user.id.toString(),
                name: req.sessionData.user.name,
                email: req.sessionData.user.email,
                emailVerified: req.sessionData.user.emailVerified,
                hasPassword: req.sessionData.user.hasPassword,
                hasGoogle: req.sessionData.user.hasGoogle,
              },
            }
          : {}),
        expiresAt: req.sessionData.expiresAt.toISOString(),
        csrfToken: newCsrf,
        googleNonce,
        googleClientId: getEnv().GOOGLE_CLIENT_ID || null,
      });
    } catch (err) {
      next(err);
    }
  });

  // DELETE /sessions/guest
  router.delete('/sessions/guest', requireSession, async (req, res, next) => {
    try {
      const sess = req.sessionData!;
      if (sess.isGuest) {
        const guestAnalyses = await AnalysisModel.find({
          'owner.type': 'guest',
          'owner.id': sess.id,
        }).select('_id');
        for (const a of guestAnalyses) {
          await deleteAnalysisCascade(a._id as mongoose.Types.ObjectId);
        }
        await SessionModel.deleteOne({ _id: sess.id });
        clearSessionCookie(res);
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/register — validates input, persists Argon2id-hashed User in MongoDB, creates authenticated session & sets cookie
  router.post('/auth/register', authRateLimiter, async (req, res, next) => {
    try {
      const body = RegisterSchema.parse(req.body);
      const existing = await UserModel.findOne({ email: body.email }).lean();
      if (existing) {
        throw new AppError(
          ERROR_CODES.EMAIL_ALREADY_REGISTERED,
          'An account with this email already exists. Please log in instead.',
        );
      }

      const passwordHash = await hashPassword(body.password);
      let user;
      try {
        user = await UserModel.create({
          name: body.name,
          email: body.email,
          passwordHash,
          emailVerifiedAt: null,
        });
      } catch (createErr: unknown) {
        if (
          createErr &&
          typeof createErr === 'object' &&
          'code' in createErr &&
          (createErr as { code?: unknown }).code === 11000
        ) {
          throw new AppError(
            ERROR_CODES.EMAIL_ALREADY_REGISTERED,
            'An account with this email already exists. Please log in instead.',
          );
        }
        throw createErr;
      }

      // Generate verification token and dispatch non-blocking verification email
      let emailSent = false;
      try {
        const rawVerifyToken = generateRandomToken(32);
        await AuthTokenModel.create({
          userId: user._id,
          kind: 'verify',
          tokenHash: sha256Hex(rawVerifyToken),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        });

        const origin = getEnv().APP_ORIGIN;
        const verifyUrl = `${origin}/verify-email?token=${encodeURIComponent(rawVerifyToken)}`;
        const mailResult = await getEmailProvider().send({
          to: user.email,
          subject: 'Verify your CodeAtlas AI email',
          text: `Verify your CodeAtlas AI account: ${verifyUrl}`,
          html: `<p>Welcome to CodeAtlas AI. <a href="${verifyUrl}">Verify your email address</a> (valid for 24 hours).</p>`,
          meta: { token: rawVerifyToken, kind: 'verify' },
        });
        emailSent = mailResult.sent;
        if (!mailResult.sent) {
          logger.warn(
            { userId: user._id.toString(), mailError: mailResult.error },
            'Verification email delivery did not succeed after registration',
          );
        }
      } catch (mailErr) {
        logger.warn(
          {
            userId: user._id.toString(),
            errName: mailErr instanceof Error ? mailErr.name : 'Error',
          },
          'Verification email step failed; user registration still succeeded',
        );
      }

      // Transfer guest analyses if registering from an active guest session, and rotate session
      let transferred = 0;
      if (req.sessionData?.isGuest) {
        transferred = await transferGuestAnalysesToUser(
          req.sessionData.id,
          user._id as mongoose.Types.ObjectId,
        );
        await SessionModel.deleteOne({ _id: req.sessionData.id });
      } else if (req.sessionData) {
        await SessionModel.deleteOne({ _id: req.sessionData.id });
      }

      const newSession = await createSessionRecord({
        isGuest: false,
        userId: user._id as mongoose.Types.ObjectId,
        ttlMs: SESSION_DEFAULT_MS,
      });
      setSessionCookie(res, newSession.rawToken, newSession.expiresAt);

      logger.info(
        {
          userId: user._id.toString(),
          transferredAnalyses: transferred,
          verificationEmailSent: emailSent,
        },
        'Registered new user account and established authenticated session',
      );

      res.status(201).json({
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        emailVerified: Boolean(user.emailVerifiedAt),
        hasPassword: Boolean(user.passwordHash),
        hasGoogle: Boolean(user.googleSub),
        csrfToken: newSession.csrfToken,
        transferredAnalyses: transferred,
        message: 'Account created successfully.',
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/verify-email
  router.post('/auth/verify-email', async (req, res, next) => {
    try {
      const { token } = VerifyEmailSchema.parse(req.body);
      const tokenHash = sha256Hex(token);
      const doc = await AuthTokenModel.findOne({
        tokenHash,
        kind: 'verify',
        usedAt: null,
        expiresAt: mongoose.trusted({ $gt: new Date() }),
      });
      if (!doc) {
        throw new AppError(ERROR_CODES.TOKEN_INVALID, 'Verification link is invalid or expired.');
      }
      doc.usedAt = new Date();
      await doc.save();
      await UserModel.updateOne({ _id: doc.userId }, { $set: { emailVerifiedAt: new Date() } });
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/verify-email/resend
  router.post('/auth/verify-email/resend', requireUser, authRateLimiter, async (req, res, next) => {
    try {
      const user = req.sessionData!.user!;
      if (!user.emailVerified) {
        const rawToken = generateRandomToken(32);
        await AuthTokenModel.create({
          userId: user.id,
          kind: 'verify',
          tokenHash: sha256Hex(rawToken),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        });
        const verifyUrl = `${getEnv().APP_ORIGIN}/verify-email?token=${encodeURIComponent(rawToken)}`;
        await getEmailProvider().send({
          to: user.email,
          subject: 'Verify your CodeAtlas AI email',
          text: `Verify your CodeAtlas AI account: ${verifyUrl}`,
          html: `<p><a href="${verifyUrl}">Verify your email address</a> (valid for 24 hours).</p>`,
          meta: { token: rawToken, kind: 'verify' },
        });
      }
      res.status(202).json({ message: 'Verification email sent if account is unverified.' });
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/login
  router.post('/auth/login', authRateLimiter, async (req, res, next) => {
    try {
      const body = LoginSchema.parse(req.body);
      const user = await UserModel.findOne({ email: body.email });
      if (!user || !user.passwordHash) {
        throw new AppError(ERROR_CODES.INVALID_CREDENTIALS, 'Invalid email or password.');
      }

      const valid = await verifyPassword(user.passwordHash, body.password);
      if (!valid) {
        throw new AppError(ERROR_CODES.INVALID_CREDENTIALS, 'Invalid email or password.');
      }

      // Transfer guest analyses if logging in from a guest session (AU-07)
      let transferred = 0;
      if (req.sessionData?.isGuest) {
        transferred = await transferGuestAnalysesToUser(
          req.sessionData.id,
          user._id as mongoose.Types.ObjectId,
        );
        await SessionModel.deleteOne({ _id: req.sessionData.id });
      } else if (req.sessionData) {
        await SessionModel.deleteOne({ _id: req.sessionData.id });
      }

      // Rotate session ID on login (Section 20)
      const ttlMs = body.remember ? SESSION_REMEMBER_MS : SESSION_DEFAULT_MS;
      const newSession = await createSessionRecord({
        isGuest: false,
        userId: user._id as mongoose.Types.ObjectId,
        ttlMs,
      });
      setSessionCookie(res, newSession.rawToken, newSession.expiresAt);

      res.json({
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        emailVerified: Boolean(user.emailVerifiedAt),
        hasPassword: Boolean(user.passwordHash),
        hasGoogle: Boolean(user.googleSub),
        csrfToken: newSession.csrfToken,
        transferredAnalyses: transferred,
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/logout
  router.post('/auth/logout', requireUser, async (req, res, next) => {
    try {
      await SessionModel.deleteOne({ _id: req.sessionData!.id });
      clearSessionCookie(res);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/google (AU-04 + Section 16.1 account linking safety)
  router.post('/auth/google', authRateLimiter, async (req, res, next) => {
    try {
      const body = GoogleAuthSchema.parse(req.body);
      const expectedNonce = req.sessionData?.googleNonce ?? body.nonce;
      if (req.sessionData?.googleNonce && req.sessionData.googleNonce !== body.nonce) {
        throw new AppError(ERROR_CODES.GOOGLE_TOKEN_INVALID, 'Session nonce mismatch.');
      }

      const identity = await verifyGoogleIdToken(body.credential, expectedNonce);

      let user = await UserModel.findOne({ googleSub: identity.sub });
      if (!user) {
        const byEmail = await UserModel.findOne({ email: identity.email });
        if (byEmail) {
          // Section 16.1: Never merge silently with a verified password account
          if (byEmail.passwordHash && byEmail.emailVerifiedAt) {
            throw new AppError(
              ERROR_CODES.ACCOUNT_LINK_REQUIRED,
              'An account with this email already exists. Log in with your password and link Google in Settings.',
            );
          }
          // If the existing account was never verified, discard its password before linking
          byEmail.passwordHash = undefined;
          byEmail.googleSub = identity.sub;
          byEmail.emailVerifiedAt = new Date();
          await byEmail.save();
          user = byEmail;
        } else {
          try {
            user = await UserModel.create({
              name: identity.name.slice(0, 80),
              email: identity.email,
              googleSub: identity.sub,
              emailVerifiedAt: new Date(),
            });
          } catch (createErr: unknown) {
            if (
              createErr &&
              typeof createErr === 'object' &&
              'code' in createErr &&
              (createErr as { code?: unknown }).code === 11000
            ) {
              const existingSub = await UserModel.findOne({ googleSub: identity.sub });
              if (existingSub) {
                user = existingSub;
              } else {
                throw new AppError(
                  ERROR_CODES.ACCOUNT_LINK_REQUIRED,
                  'An account with this email already exists. Log in with your password and link Google in Settings.',
                );
              }
            } else {
              throw createErr;
            }
          }
        }
      }

      let transferred = 0;
      if (req.sessionData?.isGuest) {
        transferred = await transferGuestAnalysesToUser(
          req.sessionData.id,
          user._id as mongoose.Types.ObjectId,
        );
        await SessionModel.deleteOne({ _id: req.sessionData.id });
      } else if (req.sessionData) {
        await SessionModel.deleteOne({ _id: req.sessionData.id });
      }

      const newSession = await createSessionRecord({
        isGuest: false,
        userId: user._id as mongoose.Types.ObjectId,
        ttlMs: SESSION_REMEMBER_MS,
      });
      setSessionCookie(res, newSession.rawToken, newSession.expiresAt);

      res.json({
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        emailVerified: true,
        hasPassword: Boolean(user.passwordHash),
        hasGoogle: true,
        csrfToken: newSession.csrfToken,
        transferredAnalyses: transferred,
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/google/link
  router.post('/auth/google/link', requireUser, async (req, res, next) => {
    try {
      const body = GoogleLinkSchema.parse(req.body);
      const user = await UserModel.findById(req.sessionData!.user!.id);
      if (!user || !user.passwordHash) {
        throw new AppError(ERROR_CODES.INVALID_CREDENTIALS, 'Password verification failed.');
      }
      const ok = await verifyPassword(user.passwordHash, body.password);
      if (!ok) {
        throw new AppError(ERROR_CODES.INVALID_CREDENTIALS, 'Password verification failed.');
      }
      const identity = await verifyGoogleIdToken(body.credential);
      if (identity.email !== user.email) {
        throw new AppError(
          ERROR_CODES.GOOGLE_TOKEN_INVALID,
          'Google account email must match your CodeAtlas account email.',
        );
      }
      user.googleSub = identity.sub;
      user.emailVerifiedAt = user.emailVerifiedAt ?? new Date();
      await user.save();
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/password/forgot (AU-05 — always returns identical 202)
  router.post('/auth/password/forgot', authRateLimiter, async (req, res, next) => {
    try {
      const { email } = ForgotPasswordSchema.parse(req.body);
      const user = await UserModel.findOne({ email }).lean();
      if (user) {
        const rawToken = generateRandomToken(32);
        await AuthTokenModel.create({
          userId: user._id,
          kind: 'reset',
          tokenHash: sha256Hex(rawToken),
          expiresAt: new Date(Date.now() + 30 * 60 * 1000), // 30 minutes
        });
        const resetUrl = `${getEnv().APP_ORIGIN}/reset-password?token=${encodeURIComponent(rawToken)}`;
        await getEmailProvider().send({
          to: user.email,
          subject: 'Reset your CodeAtlas AI password',
          text: `Reset your password (valid for 30 minutes): ${resetUrl}`,
          html: `<p><a href="${resetUrl}">Reset your CodeAtlas AI password</a> (valid for 30 minutes).</p>`,
          meta: { token: rawToken, kind: 'reset' },
        });
      }
      res.status(202).json({
        message: 'If an account matches that email, a password reset link has been sent.',
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/password/reset (revokes all sessions)
  router.post('/auth/password/reset', authRateLimiter, async (req, res, next) => {
    try {
      const body = ResetPasswordSchema.parse(req.body);
      const tokenHash = sha256Hex(body.token);
      const doc = await AuthTokenModel.findOne({
        tokenHash,
        kind: 'reset',
        usedAt: null,
        expiresAt: mongoose.trusted({ $gt: new Date() }),
      });
      if (!doc) {
        throw new AppError(ERROR_CODES.TOKEN_INVALID, 'Reset token is invalid or expired.');
      }

      doc.usedAt = new Date();
      await doc.save();

      const newHash = await hashPassword(body.password);
      await UserModel.updateOne({ _id: doc.userId }, { $set: { passwordHash: newHash } });
      await SessionModel.deleteMany({ userId: doc.userId });
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  // GET /me
  router.get('/me', requireUser, (req, res) => {
    const u = req.sessionData!.user!;
    res.json({
      id: u.id.toString(),
      name: u.name,
      email: u.email,
      emailVerified: u.emailVerified,
      hasPassword: u.hasPassword,
      hasGoogle: u.hasGoogle,
    });
  });

  // PATCH /me
  router.patch('/me', requireUser, async (req, res, next) => {
    try {
      const { name } = UpdateMeSchema.parse(req.body);
      const updated = await UserModel.findByIdAndUpdate(
        req.sessionData!.user!.id,
        { $set: { name } },
        { returnDocument: 'after' },
      ).lean();
      if (!updated) throw new AppError(ERROR_CODES.NOT_FOUND, 'User not found.');
      res.json({
        id: updated._id.toString(),
        name: updated.name,
        email: updated.email,
        emailVerified: Boolean(updated.emailVerifiedAt),
        hasPassword: Boolean(updated.passwordHash),
        hasGoogle: Boolean(updated.googleSub),
      });
    } catch (err) {
      next(err);
    }
  });

  // DELETE /me (verified cascading delete, leaves shared repositories metadata intact)
  router.delete('/me', requireUser, async (req, res, next) => {
    try {
      const body = DeleteMeSchema.parse(req.body);
      const user = await UserModel.findById(req.sessionData!.user!.id);
      if (!user) throw new AppError(ERROR_CODES.AUTH_REQUIRED, 'User not found.');

      let verified = false;
      if (body.password && user.passwordHash) {
        verified = await verifyPassword(user.passwordHash, body.password);
      } else if (body.googleCredential && user.googleSub) {
        const id = await verifyGoogleIdToken(body.googleCredential);
        verified = id.sub === user.googleSub;
      }

      if (!verified) {
        throw new AppError(ERROR_CODES.INVALID_CREDENTIALS, 'Re-authentication failed.');
      }

      const userAnalyses = await AnalysisModel.find({
        'owner.type': 'user',
        'owner.id': user._id,
      }).select('_id');

      for (const a of userAnalyses) {
        await deleteAnalysisCascade(a._id as mongoose.Types.ObjectId);
      }

      await Promise.all([
        AnalysisHistoryModel.deleteMany({ userId: user._id }),
        SearchHistoryModel.deleteMany({ userId: user._id }),
        AuthTokenModel.deleteMany({ userId: user._id }),
        SessionModel.deleteMany({ userId: user._id }),
        UserModel.deleteOne({ _id: user._id }),
      ]);

      clearSessionCookie(res);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
