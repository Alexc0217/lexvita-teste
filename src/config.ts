import { z } from 'zod';

const DEV_HMAC_DEFAULT = 'dev-hmac-secret-change-me';

/**
 * Parses "true"/"false" env strings. `z.coerce.boolean()` would turn "false" into true.
 * An empty value (e.g. `${VAR:-}` in docker compose) counts as unset.
 */
const booleanFromEnv = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  HMAC_SECRET: z.string().min(8),
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_NAME: z.string().min(1),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().min(1),
  LLM_PROVIDER: z.enum(['fake', 'groq', 'gemini']).default('fake'),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  GROQ_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  /** Unauthenticated demo chat (POST /chat + UI). Defaults to off in production. */
  DEMO_CHAT_ENABLED: booleanFromEnv,
});

type ParsedEnv = z.infer<typeof envSchema>;

export type AppConfig = Readonly<
  Omit<ParsedEnv, 'DEMO_CHAT_ENABLED'> & { DEMO_CHAT_ENABLED: boolean }
>;

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

/** Parses and validates environment variables. Fails fast on unsafe production setups. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new ConfigError(`Invalid environment configuration: ${issues}`);
  }
  const parsed = result.data;

  if (parsed.NODE_ENV === 'production' && parsed.HMAC_SECRET === DEV_HMAC_DEFAULT) {
    throw new ConfigError(
      'Refusing to start in production with the development HMAC_SECRET default.',
    );
  }
  if (parsed.LLM_PROVIDER === 'groq' && !parsed.GROQ_API_KEY) {
    throw new ConfigError('LLM_PROVIDER=groq requires GROQ_API_KEY.');
  }
  if (parsed.LLM_PROVIDER === 'gemini' && !parsed.GEMINI_API_KEY) {
    throw new ConfigError('LLM_PROVIDER=gemini requires GEMINI_API_KEY.');
  }

  return Object.freeze({
    ...parsed,
    DEMO_CHAT_ENABLED: parsed.DEMO_CHAT_ENABLED ?? parsed.NODE_ENV !== 'production',
  });
}
