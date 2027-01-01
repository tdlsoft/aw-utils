import { Request, Response, NextFunction } from 'express';
import { env } from '../../config/env';

const WINDOW_MS = 60_000;

// One bucket: every caller shares the same API key
let bucket = { count: 0, resetAt: 0 };

export function applyRateLimit(_req: Request, res: Response, next: NextFunction): void {
  const limit = env.defaultRateLimitPerMin;
  const now = Date.now();
  if (now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + WINDOW_MS };
  }

  bucket.count += 1;
  if (bucket.count > limit) {
    res.status(429).json({
      errorCode: 'RATE_LIMIT_EXCEEDED',
      message: `Rate limit of ${limit} requests per minute exceeded`,
    });
    return;
  }

  next();
}
