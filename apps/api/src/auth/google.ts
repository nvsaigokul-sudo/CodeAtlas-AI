import { OAuth2Client } from 'google-auth-library';
import { AppError, ERROR_CODES } from '@codeatlas/shared';
import { getEnv } from '../config/env.js';

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

export type GoogleVerifierFn = (
  credential: string,
  expectedNonce?: string,
) => Promise<VerifiedGoogleIdentity>;

const VALID_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

let customVerifier: GoogleVerifierFn | null = null;

export function setGoogleVerifierForTests(fn: GoogleVerifierFn | null): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Cannot override Google token verifier in production.');
  }
  customVerifier = fn;
}

export async function verifyGoogleIdToken(
  credential: string,
  expectedNonce?: string,
): Promise<VerifiedGoogleIdentity> {
  if (customVerifier) {
    return customVerifier(credential, expectedNonce);
  }

  const env = getEnv();
  if (!env.GOOGLE_CLIENT_ID) {
    throw new AppError(
      ERROR_CODES.FEATURE_UNAVAILABLE,
      'Google sign-in is not configured on this server (missing GOOGLE_CLIENT_ID).',
    );
  }

  const client = new OAuth2Client(env.GOOGLE_CLIENT_ID);
  try {
    const ticket = await client.verifyIdToken({
      idToken: credential,
      audience: env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    if (!payload || !payload.sub || !payload.email) {
      throw new AppError(ERROR_CODES.GOOGLE_TOKEN_INVALID, 'Invalid Google ID token payload.');
    }
    if (!payload.iss || !VALID_ISSUERS.has(payload.iss)) {
      throw new AppError(ERROR_CODES.GOOGLE_TOKEN_INVALID, 'Invalid Google token issuer.');
    }
    if (payload.aud !== env.GOOGLE_CLIENT_ID) {
      throw new AppError(ERROR_CODES.GOOGLE_TOKEN_INVALID, 'Invalid Google token audience.');
    }
    if (!payload.exp || payload.exp * 1000 <= Date.now()) {
      throw new AppError(ERROR_CODES.GOOGLE_TOKEN_INVALID, 'Expired Google ID token.');
    }
    if (expectedNonce && payload.nonce !== expectedNonce) {
      throw new AppError(ERROR_CODES.GOOGLE_TOKEN_INVALID, 'Google ID token nonce mismatch.');
    }
    if (!payload.email_verified) {
      throw new AppError(
        ERROR_CODES.GOOGLE_TOKEN_INVALID,
        'Google account email must be verified.',
      );
    }

    return {
      sub: payload.sub,
      email: payload.email.toLowerCase(),
      emailVerified: true,
      name: payload.name ?? payload.email.split('@')[0] ?? 'User',
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(ERROR_CODES.GOOGLE_TOKEN_INVALID, 'Google ID token verification failed.');
  }
}
