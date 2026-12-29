import { LOG_LEVEL_PRIORITY, LogContext, LogLevel } from './types';

export class LoggerConfigError extends Error {
  public readonly code = 'INVALID_LOGGER_CONFIG';

  constructor(message: string) {
    super(message);
    this.name = 'LoggerConfigError';
  }
}

export function isValidLogLevel(level: unknown): level is LogLevel {
  return typeof level === 'string' && level in LOG_LEVEL_PRIORITY;
}

export function assertValidServiceName(serviceName: unknown): asserts serviceName is string {
  if (typeof serviceName !== 'string' || serviceName.trim().length === 0) {
    throw new LoggerConfigError('serviceName is required and must be a non-empty string.');
  }
}

export function assertValidLogLevel(level: unknown, fieldName = 'minLevel'): asserts level is LogLevel {
  if (!isValidLogLevel(level)) {
    throw new LoggerConfigError(
      `${fieldName} must be one of: ${Object.keys(LOG_LEVEL_PRIORITY).join(', ')}.`,
    );
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Normalizes and validates log arguments in one shared place
 * (protects against invalid runtime inputs from plain JS callers).
 */
export function validateLogInput(
  message: unknown,
  data?: unknown,
  context?: unknown,
): {
  message: string;
  data?: Record<string, unknown>;
  context?: LogContext;
} {
  const normalizedMessage =
    typeof message === 'string'
      ? message
      : message === undefined || message === null
        ? ''
        : String(message);

  return {
    message: normalizedMessage,
    data: isPlainRecord(data) ? data : undefined,
    context: isPlainRecord(context) ? (context as LogContext) : undefined,
  };
}
