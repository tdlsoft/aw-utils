import dotenv from 'dotenv';
import { createLoggerFactory, LoggerOptions } from '@aw-utils/logger';

// The service imports the logger library only through this file
export { runWithContext, setContext } from '@aw-utils/logger';

// Reads process.env directly, not config/env: the archive job runs without DATABASE_URL
dotenv.config();

const LEVELS = ['error', 'warn', 'info', 'debug'] as const;

// The one shared logger. Use it per file: const logger = createLogger(__filename);
export const createLogger = createLoggerFactory({
  // An unknown level would silence winston; config/env reports it and stops the service
  level: LEVELS.find((level) => level === process.env.LOG_LEVEL) ?? 'info',
  logDir: process.env.LOG_DIR || undefined,
  json: process.env.LOG_FORMAT === 'json',
  // Passing redact replaces the library's list, so its defaults are repeated here
  redact: [
    'password',
    'passwordHash',
    'token',
    'authToken',
    'authorization',
    'otp',
    'panNumber',
    'aadhaar',
  ],
} satisfies LoggerOptions);
