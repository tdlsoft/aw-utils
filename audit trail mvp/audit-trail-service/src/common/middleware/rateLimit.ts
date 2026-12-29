import { Response, NextFunction } from 'express';
import { env } from '../../config/env';
import { AuthenticatedRequest } from './auth';

interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();

export function perKeyRateLimit(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const apiContext = req.apiContext;
  if (!apiContext) {
    next();
    return;
  }

  const limit = apiContext.rateLimitPerMin ?? env.defaultRateLimitPerMin;
  const now = Date.now();
  const windowMs = 60_000;

  let bucket = buckets.get(apiContext.keyHash);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(apiContext.keyHash, bucket);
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
