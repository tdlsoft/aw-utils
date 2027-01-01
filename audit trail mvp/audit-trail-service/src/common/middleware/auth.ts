import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { env } from '../../config/env';

// Hashing first gives equal lengths, which timingSafeEqual requires
const digest = (value: string): Buffer => crypto.createHash('sha256').update(value).digest();

/** Accepts a request only if `x-api-key` matches AUDIT_API_KEY. */
export function authenticateRequest(req: Request, res: Response, next: NextFunction): void {
  const key = req.header('x-api-key');
  if (!key) {
    res.status(401).json({
      errorCode: 'UNAUTHORIZED',
      message: 'Missing x-api-key header',
    });
    return;
  }

  if (!crypto.timingSafeEqual(digest(key), digest(env.apiKey))) {
    res.status(401).json({
      errorCode: 'UNAUTHORIZED',
      message: 'Invalid API key',
    });
    return;
  }

  next();
}
