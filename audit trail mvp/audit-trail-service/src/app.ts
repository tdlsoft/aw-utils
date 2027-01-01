import express from 'express';
import { globalErrorHandler } from './common/middleware/errorHandler';
import { requestContext } from './common/middleware/requestContext';
import { AuditEventController } from './controllers/auditEvent.controller';
import { createAuditEventsRouter } from './routes/auditEvents';
import { healthRouter } from './routes/health';
import { AuditEventService } from './services/auditEvent.service';

export function createApp(service: AuditEventService = new AuditEventService()) {
  const app = express();

  app.use(requestContext);
  app.use(express.json({ limit: '1mb' }));

  const auditEventController = new AuditEventController(service);

  app.use(healthRouter);
  app.use('/api/v1/audit-trail-events', createAuditEventsRouter(auditEventController));

  app.use(globalErrorHandler);

  return app;
}

export const app = createApp();
