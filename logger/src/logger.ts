import * as path from 'node:path';
import { getLogContext } from './context';
import {
  assertValidLogLevel,
  assertValidServiceName,
  LoggerConfigError,
  validateLogInput,
} from './errors';
import { formatLogEntry } from './formatters';
import { buildRedactKeySet, redactMessageString, redactValue } from './redact';
import { registerLogger, unregisterLogger } from './registry';
import { ConsoleTransport } from './transports/console';
import { RotatingFileTransport } from './transports/rotatingFile';
import {
  ErrorLogMethod,
  HttpRequestMeta,
  LevelStatus,
  LOG_LEVEL_PRIORITY,
  LogContext,
  LogEntry,
  LogFormat,
  LoggerConfig,
  LoggerInstance,
  LogLevel,
  LogMethod,
  LogTransport,
  SetLevelOptions,
} from './types';

let defaultLogger: LoggerInstance | null = null;

function serializeError(
  err: unknown,
  redactKeys: Set<string>,
): LogEntry['error'] | undefined {
  if (err === undefined || err === null) {
    return undefined;
  }
  if (err instanceof Error) {
    const redacted = redactValue(err, redactKeys) as unknown as Record<string, unknown>;
    return {
      name: typeof redacted.name === 'string' ? redacted.name : err.name,
      message: typeof redacted.message === 'string' ? redacted.message : err.message,
      stack: typeof redacted.stack === 'string' ? redacted.stack : err.stack,
      ...(redacted.code !== undefined ? { code: redacted.code as string | number } : {}),
    };
  }
  const redacted = redactValue(err, redactKeys);
  return {
    name: 'NonErrorThrown',
    message: typeof redacted === 'string' ? redacted : JSON.stringify(redacted),
  };
}

class AppLogger implements LoggerInstance {
  public readonly serviceName: string;
  private readonly environment: string;
  private readonly defaultLevel: LogLevel;
  private currentLevel: LogLevel;
  private readonly redactKeys: Set<string>;
  private readonly format: LogFormat;
  private readonly transports: LogTransport[];
  private revertTimer: ReturnType<typeof setTimeout> | null = null;
  private revertsAt: string | null = null;

  constructor(config: LoggerConfig) {
    assertValidServiceName(config.serviceName);

    const minLevel = config.minLevel ?? 'info';
    assertValidLogLevel(minLevel, 'minLevel');

    this.serviceName = config.serviceName.trim();
    this.environment = config.environment ?? process.env.NODE_ENV ?? 'production';
    this.defaultLevel = minLevel;
    this.currentLevel = minLevel;
    this.redactKeys = buildRedactKeySet(config.redactFields);
    this.format = config.format ?? 'text';
    this.transports = [];

    const consoleCfg = config.transports?.console;
    if (consoleCfg?.enabled !== false) {
      this.transports.push(
        new ConsoleTransport({
          enabled: true,
          colorize: consoleCfg?.colorize ?? false,
          format: consoleCfg?.format ?? this.format,
        }),
      );
    }

    const fileCfg = config.transports?.file;
    if (fileCfg?.enabled) {
      this.transports.push(
        new RotatingFileTransport({
          ...fileCfg,
          format: fileCfg.format ?? this.format,
        }),
      );
    }
  }

  public getLevel(): LogLevel {
    return this.currentLevel;
  }

  public getLevelStatus(): LevelStatus {
    return {
      serviceName: this.serviceName,
      currentLevel: this.currentLevel,
      defaultLevel: this.defaultLevel,
      revertsAt: this.revertsAt,
    };
  }

  public setLevel(level: LogLevel, options?: SetLevelOptions): LevelStatus {
    assertValidLogLevel(level, 'level');

    const previousLevel = this.currentLevel;
    this.clearRevertTimer();
    this.currentLevel = level;

    if (options?.ttlSeconds !== undefined) {
      if (typeof options.ttlSeconds !== 'number' || options.ttlSeconds <= 0 || !Number.isFinite(options.ttlSeconds)) {
        throw new LoggerConfigError('ttlSeconds must be a positive finite number.');
      }
      const delayMs = Math.round(options.ttlSeconds * 1000);
      this.revertsAt = new Date(Date.now() + delayMs).toISOString();
      this.revertTimer = setTimeout(() => {
        this.currentLevel = this.defaultLevel;
        this.revertTimer = null;
        this.revertsAt = null;
      }, delayMs);
      this.revertTimer.unref?.();
    }

    return {
      serviceName: this.serviceName,
      previousLevel,
      currentLevel: this.currentLevel,
      defaultLevel: this.defaultLevel,
      revertsAt: this.revertsAt,
    };
  }

  private clearRevertTimer(): void {
    if (this.revertTimer) {
      clearTimeout(this.revertTimer);
      this.revertTimer = null;
    }
    this.revertsAt = null;
  }

  private isLevelEnabled(level: LogLevel): boolean {
    return LOG_LEVEL_PRIORITY[level] >= LOG_LEVEL_PRIORITY[this.currentLevel];
  }

  private emit(
    level: LogLevel,
    message: string,
    options?: {
      error?: unknown;
      data?: Record<string, unknown>;
      context?: LogContext;
      http?: HttpRequestMeta;
    },
  ): void {
    // Hot-path optimization: exit before AsyncLocalStorage lookup or JSON/redaction work.
    if (!this.isLevelEnabled(level)) {
      return;
    }

    const validated = validateLogInput(message, options?.data, options?.context);
    const storeContext = getLogContext();
    const mergedContext: LogContext = {
      ...(storeContext ?? {}),
      ...(validated.context ?? {}),
    };

    const redactedMessage = redactMessageString(validated.message, this.redactKeys);
    const redactedContext = redactValue(mergedContext, this.redactKeys);
    const redactedData = validated.data ? redactValue(validated.data, this.redactKeys) : undefined;
    const redactedHttp = options?.http ? redactValue(options.http, this.redactKeys) : undefined;
    const serializedError = serializeError(options?.error, this.redactKeys);

    const entry: LogEntry = {
      timestamp: new Date(),
      level,
      serviceName: this.serviceName,
      environment: this.environment,
      message: redactedMessage,
      context: redactedContext,
      ...(redactedData ? { data: redactedData } : {}),
      ...(serializedError ? { error: serializedError } : {}),
      ...(redactedHttp ? { http: redactedHttp } : {}),
    };

    const formatted = formatLogEntry(entry, this.format);
    for (const transport of this.transports) {
      transport.write(formatted, entry);
    }
  }

  public debug: LogMethod = (message, data, context) => {
    this.emit('debug', message, { data, context });
  };

  public info: LogMethod = (message, data, context) => {
    this.emit('info', message, { data, context });
  };

  public warn: LogMethod = (message, data, context) => {
    this.emit('warn', message, { data, context });
  };

  public error: ErrorLogMethod = (message, error, data, context) => {
    this.emit('error', message, { error, data, context });
  };

  public fatal: ErrorLogMethod = (message, error, data, context) => {
    this.emit('fatal', message, { error, data, context });
  };

  public httpRequest(meta: HttpRequestMeta, context?: LogContext): void {
    const message = `${meta.method} ${meta.path} ${meta.statusCode} (${meta.durationMs}ms)`;
    this.emit('info', message, { http: meta, context });
  }

  public async flush(): Promise<void> {
    await Promise.all(this.transports.map((t) => t.flush()));
  }

  public async close(): Promise<void> {
    this.clearRevertTimer();
    unregisterLogger(this.serviceName);
    if (defaultLogger === this) {
      defaultLogger = null;
    }
    await Promise.all(this.transports.map((t) => t.close()));
  }
}

/**
 * Initializes and registers a logger instance for a service.
 */
export function initLogger(config: LoggerConfig): LoggerInstance {
  const instance = new AppLogger(config);
  registerLogger(instance);
  defaultLogger = instance;
  return instance;
}

function getActiveDefaultLogger(): LoggerInstance {
  if (!defaultLogger) {
    throw new LoggerConfigError('Logger not initialized. Call initLogger({ serviceName }) first.');
  }
  return defaultLogger;
}

export function setLevel(level: LogLevel, options?: SetLevelOptions): LevelStatus {
  return getActiveDefaultLogger().setLevel(level, options);
}

export const debug: LogMethod = (message, data, context) => {
  getActiveDefaultLogger().debug(message, data, context);
};

export const info: LogMethod = (message, data, context) => {
  getActiveDefaultLogger().info(message, data, context);
};

export const warn: LogMethod = (message, data, context) => {
  getActiveDefaultLogger().warn(message, data, context);
};

export const error: ErrorLogMethod = (message, err, data, context) => {
  getActiveDefaultLogger().error(message, err, data, context);
};

export const fatal: ErrorLogMethod = (message, err, data, context) => {
  getActiveDefaultLogger().fatal(message, err, data, context);
};

export function httpRequest(meta: HttpRequestMeta, context?: LogContext): void {
  getActiveDefaultLogger().httpRequest(meta, context);
}

export async function flush(): Promise<void> {
  if (defaultLogger) {
    await defaultLogger.flush();
  }
}

export async function close(): Promise<void> {
  if (defaultLogger) {
    await defaultLogger.close();
  }
}

/**
 * Returns a lightweight scoped logger wrapper that automatically attaches
 * `module: path.basename(filename)` to every log call.
 */
export function createModuleLogger(filename: string, target?: LoggerInstance) {
  const mod = { module: path.basename(filename) };
  const resolve = () => target ?? getActiveDefaultLogger();
  return {
    debug: (message: string, data?: Record<string, unknown>, context?: LogContext) =>
      resolve().debug(message, { ...mod, ...(data ?? {}) }, context),
    info: (message: string, data?: Record<string, unknown>, context?: LogContext) =>
      resolve().info(message, { ...mod, ...(data ?? {}) }, context),
    warn: (message: string, data?: Record<string, unknown>, context?: LogContext) =>
      resolve().warn(message, { ...mod, ...(data ?? {}) }, context),
    error: (message: string, err?: unknown, data?: Record<string, unknown>, context?: LogContext) =>
      resolve().error(message, err, { ...mod, ...(data ?? {}) }, context),
    fatal: (message: string, err?: unknown, data?: Record<string, unknown>, context?: LogContext) =>
      resolve().fatal(message, err, { ...mod, ...(data ?? {}) }, context),
  };
}
