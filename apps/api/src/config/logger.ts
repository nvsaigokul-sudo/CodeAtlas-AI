import pino from 'pino';

export const logger = pino({
  level: process.env.NODE_ENV === 'test' ? 'silent' : (process.env.LOG_LEVEL ?? 'info'),
  redact: {
    paths: [
      'req.headers.cookie',
      'req.headers.authorization',
      'req.headers["x-csrf-token"]',
      '*.password',
      '*.passwordHash',
      '*.confirmPassword',
      '*.token',
      '*.tokenHash',
      '*.apiKey',
      '*.secret',
      '*.credential',
    ],
    censor: '[REDACTED]',
  },
});
