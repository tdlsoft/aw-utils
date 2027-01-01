import { Request, Response } from 'express';
import { applyRateLimit } from '../../src/common/middleware/rateLimiter';
import { env } from '../../src/config/env';

describe('applyRateLimit (Unit)', () => {
  it('allows requests within limit and returns 429 RATE_LIMIT_EXCEEDED once exceeded', () => {
    env.defaultRateLimitPerMin = 2;

    const jsonMock = jest.fn();
    const statusMock = jest.fn().mockReturnValue({ json: jsonMock });
    const res = { status: statusMock } as unknown as Response;
    const next = jest.fn();

    applyRateLimit({} as Request, res, next);
    applyRateLimit({} as Request, res, next);
    expect(next).toHaveBeenCalledTimes(2);

    // 3rd request in same minute exceeds limit=2
    applyRateLimit({} as Request, res, next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(statusMock).toHaveBeenCalledWith(429);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({ errorCode: 'RATE_LIMIT_EXCEEDED' })
    );
  });
});
