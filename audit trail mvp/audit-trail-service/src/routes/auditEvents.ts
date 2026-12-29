import { Router } from 'express';
import { AuditEventController } from '../controllers/auditEvent.controller';
import { requireApiKey, requireScope } from '../common/middleware/auth';
import { perKeyRateLimit } from '../common/middleware/rateLimit';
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
    requireApiKey,
    requireScope('write'),
    perKeyRateLimit,
    validateRequest(auditEventSchema, 'body'),
    controller.recordSingle
  );

  router.post(
    '/batch',
    requireApiKey,
    requireScope('write'),
    perKeyRateLimit,
    validateRequest(batchAuditEventsSchema, 'body'),
    controller.recordBatch
  );

  router.get(
    '/',
    requireApiKey,
    requireScope('read'),
    perKeyRateLimit,
    validateRequest(queryAuditTrailSchema, 'query'),
    controller.query
  );

  return router;
}

export const auditEventsRouter = createAuditEventsRouter();
