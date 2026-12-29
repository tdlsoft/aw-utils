import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const apiContextSchema = z.object({
  name: z.string().min(1),
  keyHash: z.string().length(64, 'keyHash must be a 64-char SHA-256 hex string'),
  rateLimitPerMin: z.number().int().positive().optional(),
  scopes: z.array(z.enum(['read', 'write'])).min(1).default(['write']),
  allowedServiceNames: z.array(z.string().min(1)).optional(),
  allowedTenantIds: z.array(z.number().int().positive()).optional(),
});

export type ApiContext = z.infer<typeof apiContextSchema>;

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'staging', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(4010),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  MAX_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(500),
  DEFAULT_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(120),
  AUDIT_API_KEYS_JSON: z.string().default('[]'),
});

function loadValidatedEnv() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('Invalid environment configuration:', parsed.error.format());
    process.exit(1);
  }

  let apiKeys: ApiContext[] = [];
  try {
    const rawJson = JSON.parse(parsed.data.AUDIT_API_KEYS_JSON);
    const keysResult = z.array(apiContextSchema).safeParse(rawJson);
    if (!keysResult.success) {
      console.error('Invalid AUDIT_API_KEYS_JSON:', keysResult.error.format());
      process.exit(1);
    }
    apiKeys = keysResult.data;
  } catch (err) {
    console.error('Failed to parse AUDIT_API_KEYS_JSON as JSON:', err);
    process.exit(1);
  }

  return {
    nodeEnv: parsed.data.NODE_ENV,
    port: parsed.data.PORT,
    databaseUrl: parsed.data.DATABASE_URL,
    logLevel: parsed.data.LOG_LEVEL,
    maxBatchSize: parsed.data.MAX_BATCH_SIZE,
    defaultRateLimitPerMin: parsed.data.DEFAULT_RATE_LIMIT_PER_MIN,
    apiKeys,
  };
}

export const env = loadValidatedEnv();
