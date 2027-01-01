import { createLoggerFactory, CreateLogger, LoggerOptions } from '@aw-utils/logger';

const LEVELS = ['error', 'warn', 'info', 'debug'] as const;

// The host application must load its environment before first requiring the client.
const createLogger = createLoggerFactory({
  // An unknown level would silence winston, so fall back to 'info'
  level: LEVELS.find((level) => level === process.env.LOG_LEVEL) ?? 'info',
  logDir: process.env.LOG_DIR || undefined,
  json: process.env.LOG_FORMAT === 'json',
} satisfies LoggerOptions);

// The client's one shared logger
export const logger: ReturnType<CreateLogger> = createLogger('audit-trail-client');
