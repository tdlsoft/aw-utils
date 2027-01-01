import { Router } from 'express';
import { AuditEventController } from '../controllers/auditEvent.controller';
import { authenticateRequest } from '../common/middleware/auth';
import { setLogContext } from '../common/middleware/logContext';
import { applyRateLimit } from '../common/middleware/rateLimiter';
import { validateRequest } from '../common/middleware/validate';
import {
  auditEventSchema,
  batchAuditEventsSchema,
  queryAuditTrailSchema,
} from '../schemas/auditEvent';

export function createAuditEventsRouter(
  controller: AuditEventController = new AuditEventController()
): Router {
  const router = Router();

  router.post(
    '/',
    authenticateRequest,
    applyRateLimit,
    setLogContext,
    validateRequest(auditEventSchema, 'body'),
    controller.recordSingle
  );

  router.post(
    '/batch',
    authenticateRequest,
    applyRateLimit,
    setLogContext,
    validateRequest(batchAuditEventsSchema, 'body'),
    controller.recordBatch
  );

  router.get(
    '/',
    authenticateRequest,
    applyRateLimit,
    validateRequest(queryAuditTrailSchema, 'query'),
    controller.query
  );

  return router;
}

export const auditEventsRouter = createAuditEventsRouter();
