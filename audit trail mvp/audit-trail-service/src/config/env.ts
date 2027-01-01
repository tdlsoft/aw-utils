import dotenv from 'dotenv';
import { z } from 'zod';
import { createLogger } from '../common/logger';

dotenv.config();

const logger = createLogger(__filename);

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'staging', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(4010),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  LOG_FORMAT: z.enum(['text', 'json']).default('text'),
  LOG_DIR: z.string().optional(),
  MAX_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(500),
  DEFAULT_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(120),
  AUDIT_API_KEY: z.string().min(16, 'AUDIT_API_KEY must be at least 16 characters'),
});

function loadValidatedEnv() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    logger.error('Invalid environment configuration', parsed.error.format());
    process.exit(1);
  }

  return {
    nodeEnv: parsed.data.NODE_ENV,
    port: parsed.data.PORT,
    databaseUrl: parsed.data.DATABASE_URL,
    maxBatchSize: parsed.data.MAX_BATCH_SIZE,
    defaultRateLimitPerMin: parsed.data.DEFAULT_RATE_LIMIT_PER_MIN,
    apiKey: parsed.data.AUDIT_API_KEY,
  };
}

export const env = loadValidatedEnv();
