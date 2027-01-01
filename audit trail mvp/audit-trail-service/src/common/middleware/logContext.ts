import { Request, Response, NextFunction } from 'express';
import { setContext } from '../logger';

/** Adds the caller-sent `body.context` fields to every line logged for the request. */
export function setLogContext(req: Request, _res: Response, next: NextFunction): void {
  const context: unknown = req.body?.context;
  // Any other type is rejected by the body schema
  if (context && typeof context === 'object' && !Array.isArray(context)) {
    setContext(context as Record<string, unknown>);
  }
  next();
}
