export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'fatal';

export type LogFormat = 'text' | 'ecs';

export const LOG_LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  fatal: 50,
};

export const DEFAULT_REDACT_FIELDS: readonly string[] = [
  'password',
  'token',
  'authorization',
  'panNumber',
  'aadhaar',
];

/**
 * Flat request-scoped context stored in AsyncLocalStorage.
 * Keep values primitive/small to avoid retaining large objects on the V8 heap.
 */
export interface LogContext {
  correlationId?: string;
  serviceName?: string;
  /** Optional caller timestamp if log emission is deferred. */
  timestamp?: string;
  [key: string]: unknown;
}

export interface HttpRequestMeta {
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  ipAddress?: string;
  userAgent?: string;
  [key: string]: unknown;
}

export interface ConsoleTransportConfig {
  enabled?: boolean;
  colorize?: boolean;
  format?: LogFormat;
}

export interface FileTransportConfig {
  enabled?: boolean;
  directory?: string;
  filenamePattern?: string;
  errorFilenamePattern?: string;
  datePattern?: string;
  maxFileSizeMb?: number;
  retentionDays?: number;
  /** Alias for retentionDays, e.g. '14d' or 14 (for app-*.log). */
  maxFiles?: string | number;
  /** Separate retention days for error-*.log (defaults to retentionDays). */
  errorRetentionDays?: number;
  /** Alias for errorRetentionDays, e.g. '30d' or 30 (for error-*.log). */
  errorMaxFiles?: string | number;
  compressArchived?: boolean;
  format?: LogFormat;
}

export interface LoggerConfig {
  serviceName: string;
  environment?: string;
  minLevel?: LogLevel;
  redactFields?: string[];
  format?: LogFormat;
  transports?: {
    console?: ConsoleTransportConfig;
    file?: FileTransportConfig;
  };
}

export interface SetLevelOptions {
  ttlSeconds?: number;
}

export interface LevelStatus {
  serviceName: string;
  previousLevel?: LogLevel;
  currentLevel: LogLevel;
  defaultLevel: LogLevel;
  revertsAt: string | null;
}

export interface LogEntry {
  timestamp: Date;
  level: LogLevel;
  serviceName: string;
  environment: string;
  callerFile?: string;
  message: string;
  context: LogContext;
  data?: Record<string, unknown>;
  error?: {
    name: string;
    message: string;
    stack?: string;
    code?: string | number;
  };
  http?: HttpRequestMeta;
}

export type LogMethod = (
  message: string,
  data?: Record<string, unknown>,
  context?: LogContext,
) => void;

export type ErrorLogMethod = (
  message: string,
  error?: unknown,
  data?: Record<string, unknown>,
  context?: LogContext,
) => void;

export interface LoggerInstance {
  readonly serviceName: string;
  getLevel(): LogLevel;
  getLevelStatus(): LevelStatus;
  setLevel(level: LogLevel, options?: SetLevelOptions): LevelStatus;
  debug: LogMethod;
  info: LogMethod;
  warn: LogMethod;
  error: ErrorLogMethod;
  fatal: ErrorLogMethod;
  httpRequest(meta: HttpRequestMeta, context?: LogContext): void;
  flush(): Promise<void>;
  close(): Promise<void>;
}

export interface LogTransport {
  write(formatted: string, entry: LogEntry): void;
  flush(): Promise<void>;
  close(): Promise<void>;
}
