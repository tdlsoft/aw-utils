import { Response } from 'express';
import { AuthenticatedRequest } from '../../src/common/middleware/auth';
import { perKeyRateLimit } from '../../src/common/middleware/rateLimit';

describe('perKeyRateLimit (Unit)', () => {
  it('allows requests within limit and returns 429 RATE_LIMIT_EXCEEDED once exceeded', () => {
    const req = {
      apiContext: {
        name: 'rate-test',
        keyHash: 'f'.repeat(64),
        rateLimitPerMin: 2,
      },
    } as unknown as AuthenticatedRequest;

    const jsonMock = jest.fn();
    const statusMock = jest.fn().mockReturnValue({ json: jsonMock });
    const res = { status: statusMock } as unknown as Response;
    const next = jest.fn();

    perKeyRateLimit(req, res, next);
    perKeyRateLimit(req, res, next);
    expect(next).toHaveBeenCalledTimes(2);

    // 3rd request in same minute exceeds limit=2
    perKeyRateLimit(req, res, next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(statusMock).toHaveBeenCalledWith(429);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({ errorCode: 'RATE_LIMIT_EXCEEDED' })
    );
  });
});
