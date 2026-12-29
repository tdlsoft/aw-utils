import { Request, Response } from 'express';
import { AuditEventService } from '../services/auditEvent.service';

export class HealthController {
  constructor(
    private readonly service: AuditEventService = new AuditEventService()
  ) {}

  live = (_req: Request, res: Response): void => {
    res.status(200).json({
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
    });
  };

  ready = async (_req: Request, res: Response): Promise<void> => {
    const dbConnected = await this.service.checkHealth();
    if (dbConnected) {
      res.status(200).json({
        status: 'ok',
        database: 'connected',
        uptimeSeconds: Math.floor(process.uptime()),
      });
      return;
    }

    res.status(503).json({
      status: 'degraded',
      database: 'unreachable',
    });
  };
}
