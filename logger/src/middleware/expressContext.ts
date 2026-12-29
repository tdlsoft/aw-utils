import * as crypto from 'node:crypto';
import { getLogContext, runWithLogContext } from '../context';
import { isValidLogLevel } from '../errors';
import { getLogger, getRegisteredLoggers } from '../registry';
import { LogContext, LoggerInstance, LogLevel } from '../types';

export const CORRELATION_ID_HEADER = 'x-correlation-id';

export interface HttpRequestLike {
  headers: Record<string, string | string[] | undefined>;
  method?: string;
  path?: string;
  url?: string;
  originalUrl?: string;
  ip?: string;
  route?: { path?: string };
  body?: unknown;
}

export interface HttpResponseLike {
  statusCode: number;
  setHeader?(name: string, value: string): void;
  on?(event: 'finish', listener: () => void): void;
  status?(code: number): HttpResponseLike;
  json?(body: unknown): void;
}

export type NextFunctionLike = (err?: unknown) => void;

export interface ExpressLogMiddlewareOptions {
  logger?: LoggerInstance;
  logHttpRequests?: boolean;
  extractContext?: (req: HttpRequestLike) => Partial<LogContext>;
}

function readHeader(req: HttpRequestLike, headerName: string): string | undefined {
  const raw = req.headers[headerName] ?? req.headers[headerName.toLowerCase()];
  if (Array.isArray(raw)) {
    return raw[0];
  }
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
}

/**
 * Express / NestJS middleware that reads or generates `x-correlation-id`,
 * binds request-scoped context via AsyncLocalStorage, and optionally logs completed HTTP requests.
 */
export function createExpressLogMiddleware(options: ExpressLogMiddlewareOptions = {}) {
  return function awLoggerMiddleware(
    req: HttpRequestLike,
    res: HttpResponseLike,
    next: NextFunctionLike,
  ): void {
    const startMs = Date.now();
    const correlationId = readHeader(req, CORRELATION_ID_HEADER) ?? crypto.randomUUID();
    res.setHeader?.(CORRELATION_ID_HEADER, correlationId);

    const routePath = req.route?.path ?? req.path ?? req.originalUrl ?? req.url ?? '/';

    const baseContext: LogContext = {
      correlationId,
      ...(options.extractContext ? options.extractContext(req) : {}),
    };

    runWithLogContext(baseContext, () => {
      if (options.logHttpRequests && options.logger && res.on) {
        res.on('finish', () => {
          options.logger?.httpRequest({
            method: (req.method ?? 'GET').toUpperCase(),
            path: req.originalUrl ?? req.url ?? routePath,
            statusCode: res.statusCode,
            durationMs: Date.now() - startMs,
            ipAddress: req.ip,
          });
        });
      }
      next();
    });
  };
}

/**
 * Returns `x-correlation-id` header from the active AsyncLocalStorage context
 * for propagating trace context across outbound HTTP calls.
 */
export function getOutboundCorrelationHeaders(): Record<string, string> {
  const ctx = getLogContext();
  if (!ctx?.correlationId) {
    return {};
  }
  return {
    [CORRELATION_ID_HEADER]: String(ctx.correlationId),
  };
}

/**
 * Creates framework-agnostic handlers for `GET /internal/logger/level` and `POST /internal/logger/level`.
 */
export function createLevelControlHandlers(serviceName?: string) {
  function resolveTarget(): LoggerInstance | undefined {
    if (serviceName) {
      return getLogger(serviceName);
    }
    return getRegisteredLoggers()[0];
  }

  return {
    getLevelHandler(_req: HttpRequestLike, res: HttpResponseLike): void {
      const target = resolveTarget();
      if (!target) {
        res.status?.(404).json?.({ error: 'Logger instance not found' });
        return;
      }
      res.status?.(200).json?.(target.getLevelStatus());
    },

    postLevelHandler(req: HttpRequestLike, res: HttpResponseLike): void {
      const target = resolveTarget();
      if (!target) {
        res.status?.(404).json?.({ error: 'Logger instance not found' });
        return;
      }
      const body = (req.body ?? {}) as { level?: unknown; ttlSeconds?: unknown };
      if (!isValidLogLevel(body.level)) {
        res.status?.(400).json?.({ error: 'Invalid log level' });
        return;
      }
      const ttlSeconds =
        typeof body.ttlSeconds === 'number' ? body.ttlSeconds : undefined;
      const status = target.setLevel(body.level as LogLevel, { ttlSeconds });
      res.status?.(200).json?.(status);
    },
  };
}
