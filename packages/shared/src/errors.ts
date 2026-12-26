export const ERROR_CODES = {
  // 400
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  INVALID_REPO_URL: 'INVALID_REPO_URL',
  TOKEN_INVALID: 'TOKEN_INVALID',
  // 401
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  GOOGLE_TOKEN_INVALID: 'GOOGLE_TOKEN_INVALID',
  // 403
  CSRF_FAILED: 'CSRF_FAILED',
  EMAIL_UNVERIFIED: 'EMAIL_UNVERIFIED',
  // 404
  NOT_FOUND: 'NOT_FOUND',
  REPO_NOT_FOUND: 'REPO_NOT_FOUND',
  // 409
  NOT_READY: 'NOT_READY',
  STATE_CONFLICT: 'STATE_CONFLICT',
  DIFF_CHANGED: 'DIFF_CHANGED',
  ACCOUNT_LINK_REQUIRED: 'ACCOUNT_LINK_REQUIRED',
  // 413 / 422
  REPO_TOO_LARGE: 'REPO_TOO_LARGE',
  REPO_EMPTY: 'REPO_EMPTY',
  NO_SUPPORTED_FILES: 'NO_SUPPORTED_FILES',
  PATCH_DOES_NOT_APPLY: 'PATCH_DOES_NOT_APPLY',
  // 429
  RATE_LIMITED: 'RATE_LIMITED',
  QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',
  // 500 / 502 / 503
  INTERNAL: 'INTERNAL',
  UPSTREAM_FAILED: 'UPSTREAM_FAILED',
  CAPACITY_REACHED: 'CAPACITY_REACHED',
  FEATURE_UNAVAILABLE: 'FEATURE_UNAVAILABLE',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  INVALID_REPO_URL: 400,
  TOKEN_INVALID: 400,
  AUTH_REQUIRED: 401,
  INVALID_CREDENTIALS: 401,
  GOOGLE_TOKEN_INVALID: 401,
  CSRF_FAILED: 403,
  EMAIL_UNVERIFIED: 403,
  NOT_FOUND: 404,
  REPO_NOT_FOUND: 404,
  NOT_READY: 409,
  STATE_CONFLICT: 409,
  DIFF_CHANGED: 409,
  ACCOUNT_LINK_REQUIRED: 409,
  REPO_TOO_LARGE: 413,
  REPO_EMPTY: 422,
  NO_SUPPORTED_FILES: 422,
  PATCH_DOES_NOT_APPLY: 422,
  RATE_LIMITED: 429,
  QUOTA_EXCEEDED: 429,
  INTERNAL: 500,
  UPSTREAM_FAILED: 502,
  CAPACITY_REACHED: 503,
  FEATURE_UNAVAILABLE: 503,
};

export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details: ApiErrorDetail[];
    requestId: string;
  };
}

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly details: ApiErrorDetail[];

  constructor(code: ErrorCode, message: string, details: ApiErrorDetail[] = []) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = ERROR_HTTP_STATUS[code];
    this.details = details;
  }
}
