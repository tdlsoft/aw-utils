import * as crypto from 'node:crypto';
import { runWithLogContext } from '../context';
import { CORRELATION_ID_HEADER } from '../middleware/expressContext';
import { LogContext, LoggerInstance } from '../types';

/**
 * Structural equivalent of NestJS `LoggerService` (avoids a hard `@nestjs/common` dependency).
 */
export interface NestLoggerServiceLike {
  log(message: unknown, ...optionalParams: unknown[]): void;
  error(message: unknown, ...optionalParams: unknown[]): void;
  warn(message: unknown, ...optionalParams: unknown[]): void;
  debug?(message: unknown, ...optionalParams: unknown[]): void;
  verbose?(message: unknown, ...optionalParams: unknown[]): void;
  fatal?(message: unknown, ...optionalParams: unknown[]): void;
  onModuleDestroy?(): Promise<void>;
}

/**
 * Structural equivalent of NestJS `ExecutionContext` / `CallHandler`.
 */
export interface NestExecutionContextLike {
  switchToHttp(): {
    getRequest(): {
      headers?: Record<string, string | string[] | undefined>;
      method?: string;
      path?: string;
      url?: string;
      originalUrl?: string;
      ip?: string;
      route?: { path?: string };
      user?: {
        id?: string | number;
        sub?: string | number;
        tenantId?: string | number;
        deptId?: string;
      };
    };
    getResponse(): {
      statusCode?: number;
      setHeader?(name: string, value: string): void;
      on?(event: 'finish', listener: () => void): void;
    };
  };
}

export interface NestCallHandlerLike<T = unknown> {
  handle(): T;
}

export interface NestLogContextInterceptorOptions {
  logger?: LoggerInstance;
  logHttpRequests?: boolean;
  extractContext?: (req: ReturnType<ReturnType<NestExecutionContextLike['switchToHttp']>['getRequest']>) => Partial<LogContext>;
}

/**
 * NestJS `LoggerService` adapter backed by `@aw-utils/logger`.
 * Pass to `app.useLogger(new AwLoggerService(logger))` so framework and app logs share one format.
 */
export class AwLoggerService implements NestLoggerServiceLike {
  constructor(private readonly logger: LoggerInstance) {}

  private normalizeMessage(message: unknown): string {
    return typeof message === 'string' ? message : String(message);
  }

  private extractNestContext(optionalParams: unknown[]): LogContext | undefined {
    const last = optionalParams[optionalParams.length - 1];
    if (typeof last === 'string' && last.trim().length > 0) {
      return { action: last };
    }
    return undefined;
  }

  public log(message: unknown, ...optionalParams: unknown[]): void {
    this.logger.info(this.normalizeMessage(message), undefined, this.extractNestContext(optionalParams));
  }

  public warn(message: unknown, ...optionalParams: unknown[]): void {
    this.logger.warn(this.normalizeMessage(message), undefined, this.extractNestContext(optionalParams));
  }

  public debug(message: unknown, ...optionalParams: unknown[]): void {
    this.logger.debug(this.normalizeMessage(message), undefined, this.extractNestContext(optionalParams));
  }

  public verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.logger.debug(this.normalizeMessage(message), undefined, this.extractNestContext(optionalParams));
  }

  public error(message: unknown, ...optionalParams: unknown[]): void {
    const trace = typeof optionalParams[0] === 'string' ? optionalParams[0] : undefined;
    const errObj = optionalParams[0] instanceof Error ? optionalParams[0] : trace ? new Error(trace) : undefined;
    this.logger.error(this.normalizeMessage(message), errObj, undefined, this.extractNestContext(optionalParams));
  }

  public fatal(message: unknown, ...optionalParams: unknown[]): void {
    const errObj = optionalParams[0] instanceof Error ? optionalParams[0] : undefined;
    this.logger.fatal(this.normalizeMessage(message), errObj, undefined, this.extractNestContext(optionalParams));
  }

  public async onModuleDestroy(): Promise<void> {
    await this.logger.flush();
    await this.logger.close();
  }
}

function readHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  headerName: string,
): string | undefined {
  if (!headers) return undefined;
  const raw = headers[headerName] ?? headers[headerName.toLowerCase()];
  if (Array.isArray(raw)) return raw[0];
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
}

/**
 * Creates a NestJS-compatible interceptor that runs **after guards** (so `req.user` is populated),
 * binds AsyncLocalStorage context via `runWithLogContext`, and optionally logs HTTP request latency.
 */
export function createLogContextInterceptor(options: NestLogContextInterceptorOptions = {}) {
  return {
    intercept<T>(context: NestExecutionContextLike, next: NestCallHandlerLike<T>): T {
      const http = context.switchToHttp();
      const req = http.getRequest();
      const res = http.getResponse();
      const startMs = Date.now();

      const correlationId = readHeader(req.headers, CORRELATION_ID_HEADER) ?? crypto.randomUUID();
      res.setHeader?.(CORRELATION_ID_HEADER, correlationId);

      const method = (req.method ?? 'GET').toUpperCase();
      const routePath = req.route?.path ?? req.path ?? req.originalUrl ?? req.url ?? '/';

      const logCtx: LogContext = {
        correlationId,
        ...(req.user?.tenantId !== undefined ? { tenantId: req.user.tenantId } : {}),
        ...(req.user?.id !== undefined
          ? { userId: req.user.id }
          : req.user?.sub !== undefined
            ? { userId: req.user.sub }
            : {}),
        ...(req.user?.deptId ? { deptId: req.user.deptId } : {}),
        action: `${method} ${routePath}`,
        ...(options.extractContext ? options.extractContext(req) : {}),
      };

      return runWithLogContext(logCtx, () => {
        if (options.logHttpRequests && options.logger && res.on) {
          res.on('finish', () => {
            options.logger?.httpRequest({
              method,
              path: req.originalUrl ?? req.url ?? routePath,
              statusCode: res.statusCode ?? 200,
              durationMs: Date.now() - startMs,
              ipAddress: req.ip,
            });
          });
        }
        return next.handle();
      });
    },
  };
}

/**
 * Helper metadata for wiring `AwLoggerService` into a NestJS `@Global()` module
 * without coupling `@aw-utils/logger` to `@nestjs/common`.
 */
export function createAwLoggerModuleConfig(
  logger: LoggerInstance,
  options: Omit<NestLogContextInterceptorOptions, 'logger'> = {},
) {
  const loggerService = new AwLoggerService(logger);
  const contextInterceptor = createLogContextInterceptor({ ...options, logger });
  return {
    loggerService,
    contextInterceptor,
    providers: [
      { provide: AwLoggerService, useValue: loggerService },
    ],
    exports: [AwLoggerService],
  };
}
