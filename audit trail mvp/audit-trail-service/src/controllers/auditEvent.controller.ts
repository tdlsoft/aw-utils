import { Response, NextFunction } from 'express';
import { AuthenticatedRequest, assertKeyCanAccess } from '../common/middleware/auth';
import { ValidatedRequest } from '../common/middleware/validate';
import { AuditEventInput } from '../schemas/auditEvent';
import { AuditEventService } from '../services/auditEvent.service';

export class AuditEventController {
  constructor(
    private readonly service: AuditEventService = new AuditEventService()
  ) {}

  recordSingle = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const event = req.body as AuditEventInput;
      assertKeyCanAccess(req.apiContext, {
        tenantId: event.tenantId,
        serviceName: event.serviceName,
      });
      const result = await this.service.recordSingle(event);
      res.status(result.duplicate ? 200 : 201).json(result);
    } catch (err) {
      next(err);
    }
  };

  recordBatch = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const events = req.body.events as AuditEventInput[];
      // All-or-nothing authorization check before inserting any row
      for (const event of events) {
        assertKeyCanAccess(req.apiContext, {
          tenantId: event.tenantId,
          serviceName: event.serviceName,
        });
      }
      const result = await this.service.recordBatch(events);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  };

  query = async (
    req: AuthenticatedRequest & ValidatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const query = req.validatedQuery!;
      assertKeyCanAccess(req.apiContext, {
        tenantId: query.tenantId,
        serviceName: query.serviceName,
      });
      const result = await this.service.query(query);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };
}
