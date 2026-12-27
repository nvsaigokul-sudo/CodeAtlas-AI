export interface ApiErrorShape {
  code: string;
  message: string;
  details: Array<{ field?: string; message: string }>;
  requestId: string;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details: Array<{ field?: string; message: string }>;
  public readonly requestId: string;

  constructor(status: number, err: ApiErrorShape) {
    super(err.message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = err.code;
    this.details = err.details ?? [];
    this.requestId = err.requestId ?? '';
  }
}

export function formatApiError(err: unknown, fallback: string): string {
  if (err instanceof ApiClientError) {
    if (err.code === 'VALIDATION_FAILED' && err.details.length > 0) {
      return err.details.map((d) => d.message).join(' ');
    }
    return err.message || fallback;
  }
  if (err instanceof TypeError) {
    return 'Unable to reach the server. Please check your connection and try again.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

export interface SessionState {
  kind: 'guest' | 'user';
  user?: {
    id: string;
    name: string;
    email: string;
    emailVerified: boolean;
    hasPassword?: boolean;
    hasGoogle?: boolean;
  };
  expiresAt: string;
  csrfToken: string;
  googleNonce?: string;
  googleClientId?: string | null;
}

export interface AuthRuntimeConfig {
  googleClientId: string | null;
  googleConfigured?: boolean;
  emailDeliveryConfigured: boolean;
}

let currentCsrfToken = '';
let bootstrapPromise: Promise<SessionState> | null = null;

async function parseErrorResponse(res: Response, fallbackMessage: string): Promise<ApiClientError> {
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  const errObj = (json as { error?: ApiErrorShape } | null)?.error ?? {
    code: 'INTERNAL',
    message: fallbackMessage,
    details: [],
    requestId: '',
  };
  return new ApiClientError(res.status, errObj);
}

export async function fetchAuthConfig(): Promise<AuthRuntimeConfig> {
  const res = await fetch('/api/v1/auth/config', {
    method: 'GET',
    credentials: 'include',
  });
  if (!res.ok) {
    return {
      googleClientId: (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || null,
      emailDeliveryConfigured: false,
    };
  }
  return (await res.json()) as AuthRuntimeConfig;
}

export function setCsrfToken(token: string) {
  currentCsrfToken = token;
}

export function getCsrfToken(): string {
  return currentCsrfToken;
}

export async function bootstrapSession(forceRefresh = false): Promise<SessionState> {
  if (!forceRefresh && bootstrapPromise) return bootstrapPromise;

  bootstrapPromise = (async () => {
    const res = await fetch('/api/v1/sessions/current', {
      method: 'GET',
      credentials: 'include',
    });

    if (res.ok) {
      const data = (await res.json()) as SessionState;
      currentCsrfToken = data.csrfToken;
      return data;
    }

    // PRD 16.5 CSRF bootstrap: POST /sessions/guest on 401
    const guestRes = await fetch('/api/v1/sessions/guest', {
      method: 'POST',
      credentials: 'include',
    });

    if (!guestRes.ok) {
      throw await parseErrorResponse(guestRes, 'Could not initialize guest session.');
    }

    const guestData = (await guestRes.json()) as {
      expiresAt: string;
      csrfToken: string;
      googleNonce?: string;
      googleClientId?: string | null;
    };
    currentCsrfToken = guestData.csrfToken;
    return {
      kind: 'guest',
      expiresAt: guestData.expiresAt,
      csrfToken: guestData.csrfToken,
      googleNonce: guestData.googleNonce,
      googleClientId: guestData.googleClientId ?? null,
    };
  })();

  try {
    return await bootstrapPromise;
  } finally {
    bootstrapPromise = null;
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    headers?: Record<string, string>;
    skipBootstrap?: boolean;
  } = {},
  _csrfRetried = false,
): Promise<T> {
  const method = options.method ?? 'GET';
  if (!options.skipBootstrap && !currentCsrfToken) {
    await bootstrapSession();
  }

  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(method !== 'GET' && currentCsrfToken ? { 'X-CSRF-Token': currentCsrfToken } : {}),
    ...(options.headers ?? {}),
  };

  const res = await fetch(`/api/v1${path}`, {
    method,
    credentials: 'include',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  if (res.status === 204) {
    return undefined as T;
  }

  if (!res.ok) {
    const apiErr = await parseErrorResponse(res, `Request failed with status ${res.status}`);
    // Recover once if synchronizer CSRF token rotated in another tab (never retry Origin rejections)
    if (
      !_csrfRetried &&
      !options.skipBootstrap &&
      method !== 'GET' &&
      apiErr.status === 403 &&
      apiErr.code === 'CSRF_FAILED' &&
      apiErr.message.includes('X-CSRF-Token')
    ) {
      await bootstrapSession(true);
      return apiRequest<T>(path, options, true);
    }
    throw apiErr;
  }

  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (
    json &&
    typeof json === 'object' &&
    'csrfToken' in json &&
    typeof (json as { csrfToken?: unknown }).csrfToken === 'string'
  ) {
    currentCsrfToken = (json as { csrfToken: string }).csrfToken;
  }

  return json as T;
}
