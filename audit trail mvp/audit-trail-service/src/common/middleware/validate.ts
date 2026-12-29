import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { DomainError } from '../errors/domainError';
import { QueryAuditTrailInput } from '../../schemas/auditEvent';

export type ValidationSource = 'body' | 'query' | 'params';

export interface ValidatedRequest extends Request {
  validatedQuery?: QueryAuditTrailInput;
}

function formatZodDetails(error: z.ZodError) {
  return error.issues.map((issue) => ({
    field: issue.path.join('.') || 'body',
    issue: issue.message,
  }));
}

export function validateRequest<T extends z.ZodTypeAny>(
  schema: T,
  source: ValidationSource = 'body'
) {
  return (req: ValidatedRequest, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req[source]);
    if (!parsed.success) {
      const isQuery = source === 'query';
      const missingTenant = isQuery && !req.query.tenantId;

      next(
        new DomainError(
          400,
          isQuery ? 'INVALID_QUERY' : 'VALIDATION_ERROR',
          missingTenant
            ? 'tenantId is required'
            : isQuery
              ? 'Invalid query parameters'
              : 'Invalid request payload',
          formatZodDetails(parsed.error)
        )
      );
      return;
    }

    if (source === 'query') {
      req.validatedQuery = parsed.data;
    } else {
      req[source] = parsed.data;
    }

    next();
  };
}
