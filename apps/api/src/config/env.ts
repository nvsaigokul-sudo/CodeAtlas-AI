import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: '../../.env' });
dotenv.config();

function normalizeOriginValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return new URL(trimmed).origin;
}

const OptionalOriginSchema = z
  .string()
  .optional()
  .default('')
  .transform((v) => v.trim())
  .refine(
    (v) =>
      v === '' ||
      (() => {
        try {
          new URL(v);
          return true;
        } catch {
          return false;
        }
      })(),
    {
      message: 'Must be a valid URL',
    },
  )
  .transform((v) => (v ? normalizeOriginValue(v) : ''));

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  APP_ORIGIN: OptionalOriginSchema,
  RENDER_EXTERNAL_URL: OptionalOriginSchema,
  ALLOWED_ORIGINS: z.string().optional().default(''),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  SESSION_SECRET: z.string().min(16, 'SESSION_SECRET must be at least 16 characters'),
  GOOGLE_CLIENT_ID: z
    .string()
    .default('')
    .transform((v) => v.trim()),
  GITHUB_TOKEN: z
    .string()
    .default('')
    .transform((v) => v.trim()),
  AI_PROVIDER: z
    .string()
    .default('null')
    .transform((v) => v.trim().toLowerCase())
    .pipe(z.enum(['gemini', 'ollama', 'null', 'fake'])),
  GEMINI_API_KEY: z
    .string()
    .default('')
    .transform((v) => v.trim()),
  GOOGLE_API_KEY: z
    .string()
    .default('')
    .transform((v) => v.trim()),
  GOOGLE_GEMINI_API_KEY: z
    .string()
    .default('')
    .transform((v) => v.trim()),
  GEMINI_MODEL: z
    .string()
    .default('')
    .transform((v) => v.trim()),
  OLLAMA_BASE_URL: z
    .string()
    .default('http://localhost:11434')
    .transform((v) => v.trim()),
  OLLAMA_MODEL: z
    .string()
    .default('qwen3.5:4b')
    .transform((v) => v.trim()),
  AI_API_KEY: z
    .string()
    .default('')
    .transform((v) => v.trim()),
  AI_MODEL: z.string().default('gemini-2.5-flash'),
  AI_MAX_RPM: z.coerce.number().int().min(1).max(120).default(10),
  EMAIL_PROVIDER: z.enum(['resend', 'brevo', 'console']).default('console'),
  EMAIL_API_KEY: z
    .string()
    .default('')
    .transform((v) => v.trim()),
  EMAIL_FROM: z.string().default('noreply@codeatlas.local'),
  STORAGE_BUDGET_MB: z.coerce.number().int().min(50).default(450),
  ENABLE_TEST_SANDBOX: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  MAX_ARCHIVE_MB: z.coerce.number().int().min(1).default(25),
  MAX_PARSED_FILES: z.coerce.number().int().min(10).default(600),
  GUEST_DAILY_LIMIT: z.coerce.number().int().min(1).default(3),
  REGISTERED_DAILY_LIMIT: z.coerce.number().int().min(1).default(10),
});

export type AppEnv = Omit<z.infer<typeof EnvSchema>, 'APP_ORIGIN'> & {
  APP_ORIGIN: string;
};

let cachedEnv: AppEnv | null = null;

export function getAllowedOrigins(env: AppEnv): Set<string> {
  const allowed = new Set<string>([env.APP_ORIGIN]);
  if (env.RENDER_EXTERNAL_URL) {
    allowed.add(env.RENDER_EXTERNAL_URL);
  }
  if (env.ALLOWED_ORIGINS) {
    for (const part of env.ALLOWED_ORIGINS.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      try {
        allowed.add(new URL(trimmed).origin);
      } catch {
        // Ignore malformed entries
      }
    }
  }
  if (env.NODE_ENV !== 'production') {
    allowed.add(`http://localhost:${env.PORT}`);
    allowed.add(`http://127.0.0.1:${env.PORT}`);
    allowed.add('http://localhost:5173');
    allowed.add('http://127.0.0.1:5173');
  }
  return allowed;
}

export function loadEnv(overrides?: Partial<Record<string, string>>): AppEnv {
  const raw = { ...process.env, ...(overrides ?? {}) };
  const parsed = EnvSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  if (parsed.data.NODE_ENV === 'production' && parsed.data.AI_PROVIDER === 'fake') {
    throw new Error('AI_PROVIDER=fake is forbidden in production.');
  }
  if (parsed.data.NODE_ENV === 'production' && parsed.data.AI_PROVIDER === 'ollama') {
    throw new Error(
      'AI_PROVIDER=ollama is strictly for local development/testing and is forbidden in production. Configure AI_PROVIDER=gemini with GEMINI_API_KEY.',
    );
  }
  const resolvedAppOrigin =
    parsed.data.APP_ORIGIN || parsed.data.RENDER_EXTERNAL_URL || 'http://localhost:5173';
  const resolvedGeminiKey =
    parsed.data.GEMINI_API_KEY || parsed.data.GOOGLE_GEMINI_API_KEY || parsed.data.GOOGLE_API_KEY;
  cachedEnv = {
    ...parsed.data,
    GEMINI_API_KEY: resolvedGeminiKey,
    APP_ORIGIN: resolvedAppOrigin,
  };
  return cachedEnv;
}

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    return loadEnv();
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
