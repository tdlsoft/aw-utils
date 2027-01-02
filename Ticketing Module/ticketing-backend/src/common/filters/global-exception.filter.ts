import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus
} from '@nestjs/common';
import { AppError } from '@aw-utils/ticketing-engine';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse();
    const req = ctx.getRequest();

    const correlationId = (req.headers?.['x-correlation-id'] as string) ?? 'unknown';
    const timestamp = new Date().toISOString();

    if (exception instanceof AppError) {
      res.status(exception.httpStatus).json({
        success: false,
        error: {
          code: exception.code,
          message: exception.message,
          details: exception.details ?? null
        },
        meta: { correlationId, timestamp }
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const message =
        typeof body === 'string'
          ? body
          : ((body as { message?: string | string[] }).message ?? exception.message);
      res.status(status).json({
        success: false,
        error: {
          code: status === 400 ? 'INVALID_INPUT' : status === 403 ? 'FORBIDDEN' : 'HTTP_ERROR',
          message: Array.isArray(message) ? message.join('; ') : message,
          details: typeof body === 'object' ? body : null
        },
        meta: { correlationId, timestamp }
      });
      return;
    }

    // Log unhandled exceptions for server-side diagnostics
    console.error(`[UnhandledException] ${req.method} ${req.url} (${correlationId}):`, exception);

    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
        details: null
      },
      meta: { correlationId, timestamp }
    });
  }
}
