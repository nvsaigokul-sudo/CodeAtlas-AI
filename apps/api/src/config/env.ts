import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: '../../.env' });
dotenv.config();

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  APP_ORIGIN: z.string().url().default('http://localhost:5173'),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  SESSION_SECRET: z.string().min(16, 'SESSION_SECRET must be at least 16 characters'),
  GOOGLE_CLIENT_ID: z.string().default(''),
  GITHUB_TOKEN: z.string().default(''),
  AI_PROVIDER: z.enum(['gemini', 'null', 'fake']).default('null'),
  AI_API_KEY: z.string().default(''),
  AI_MODEL: z.string().default('gemini-3.8-flash'),
  AI_MAX_RPM: z.coerce.number().int().min(1).max(120).default(10),
  EMAIL_PROVIDER: z.enum(['resend', 'brevo', 'console']).default('console'),
  EMAIL_API_KEY: z.string().default(''),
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

export type AppEnv = z.infer<typeof EnvSchema>;

let cachedEnv: AppEnv | null = null;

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
  cachedEnv = parsed.data;
  return parsed.data;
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
