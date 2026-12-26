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
}

let currentCsrfToken = '';
let bootstrapPromise: Promise<SessionState> | null = null;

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
      throw new Error('Could not initialize guest session.');
    }

    const guestData = (await guestRes.json()) as {
      expiresAt: string;
      csrfToken: string;
      googleNonce?: string;
    };
    currentCsrfToken = guestData.csrfToken;
    return {
      kind: 'guest',
      expiresAt: guestData.expiresAt,
      csrfToken: guestData.csrfToken,
      googleNonce: guestData.googleNonce,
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

  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (!res.ok) {
    const errObj = (json as { error?: ApiErrorShape } | null)?.error ?? {
      code: 'INTERNAL',
      message: `Request failed with status ${res.status}`,
      details: [],
      requestId: '',
    };
    throw new ApiClientError(res.status, errObj);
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
