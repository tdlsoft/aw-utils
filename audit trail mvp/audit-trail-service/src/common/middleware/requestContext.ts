import { AsyncResource } from 'async_hooks';
import { randomUUID } from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { runWithContext } from '@aw-utils/logger';
import { createLogger } from '../logger';

const logger = createLogger(__filename);

/**
 * Reads or generates `x-correlation-id`, adds it to every line logged for the request,
 * and logs each finished request.
 */
export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const startMs = Date.now();
  const correlationId = req.header('x-correlation-id')?.trim() || randomUUID();
  res.setHeader('x-correlation-id', correlationId);

  runWithContext({ correlationId }, () => {
    // bind: the 'finish' event would otherwise run outside this context
    res.on(
      'finish',
      AsyncResource.bind(() => {
        const durationMs = Date.now() - startMs;
        logger.info(`${req.method} ${req.originalUrl} ${res.statusCode} (${durationMs}ms)`, {
          statusCode: res.statusCode,
          durationMs,
          ipAddress: req.ip,
        });
      })
    );
    next();
  });
}
