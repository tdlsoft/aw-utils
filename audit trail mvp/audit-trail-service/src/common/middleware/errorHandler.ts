import { Request, Response, NextFunction } from 'express';
import { getLogContext } from '@aw-utils/logger';
import { DomainError } from '../errors/domainError';
import { logger } from '../logger';

export function globalErrorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof DomainError) {
    res.status(err.statusCode).json({
      errorCode: err.errorCode,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }

  if (err && typeof err === 'object' && 'type' in err) {
    const errObj = err as { type?: string };
    if (errObj.type === 'entity.too.large') {
      res.status(413).json({
        errorCode: 'PAYLOAD_TOO_LARGE',
        message: 'Request body exceeds 1 MB limit',
      });
      return;
    }
    if (errObj.type === 'entity.parse.failed') {
      res.status(400).json({
        errorCode: 'VALIDATION_ERROR',
        message: 'Invalid JSON payload',
      });
      return;
    }
  }

  logger.error('Unhandled error in request pipeline', err, {
    correlationId: getLogContext()?.correlationId,
    source: req.originalUrl,
  });

  res.status(500).json({
    errorCode: 'INTERNAL_ERROR',
    message: 'An unexpected internal error occurred',
  });
}
