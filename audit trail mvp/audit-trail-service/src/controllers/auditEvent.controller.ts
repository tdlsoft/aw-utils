import { Request, Response, NextFunction } from 'express';
import { ValidatedRequest } from '../common/middleware/validate';
import { AuditEventInput } from '../schemas/auditEvent';
import { AuditEventService } from '../services/auditEvent.service';

export class AuditEventController {
  constructor(
    private readonly service: AuditEventService = new AuditEventService()
  ) {}

  recordSingle = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const event = req.body as AuditEventInput;
      const result = await this.service.recordSingle(event);
      res.status(result.duplicate ? 200 : 201).json(result);
    } catch (err) {
      next(err);
    }
  };

  recordBatch = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const events = req.body.events as AuditEventInput[];
      const result = await this.service.recordBatch(events);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  };

  query = async (
    req: ValidatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const query = req.validatedQuery!;
      const result = await this.service.query(query);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };
}
