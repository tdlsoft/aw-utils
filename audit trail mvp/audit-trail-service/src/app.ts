import express from 'express';
import { globalErrorHandler } from './common/middleware/errorHandler';
import { requestContext } from './common/middleware/requestContext';
import { AuditEventController } from './controllers/auditEvent.controller';
import { HealthController } from './controllers/health.controller';
import { createAuditEventsRouter } from './routes/auditEvents';
import { createHealthRouter } from './routes/health';
import { AuditEventService } from './services/auditEvent.service';

export function createApp(service: AuditEventService = new AuditEventService()) {
  const app = express();

  app.use(requestContext);
  app.use(express.json({ limit: '1mb' }));

  const healthController = new HealthController(service);
  const auditEventController = new AuditEventController(service);

  app.use(createHealthRouter(healthController));
  app.use('/api/v1/audit-trail-events', createAuditEventsRouter(auditEventController));

  app.use(globalErrorHandler);

  return app;
}

export const app = createApp();
