import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  closeAllLoggers,
  createLevelControlHandlers,
  initLogger,
  LoggerConfigError,
  setGlobalLevel,
} from '../src';

describe('Registry & runtime log level control', () => {
  afterEach(async () => {
    vi.useRealTimers();
    await closeAllLoggers();
  });

  it('validates config fail-fast on initLogger', () => {
    expect(() => initLogger({ serviceName: '' })).toThrow(LoggerConfigError);
    expect(() =>
      initLogger({ serviceName: 'api', minLevel: 'verbose' as never }),
    ).toThrow(LoggerConfigError);
  });

  it('supports setLevel with ttlSeconds auto-revert back to baseline', () => {
    vi.useFakeTimers();

    const logger = initLogger({
      serviceName: 'core-api',
      minLevel: 'info',
      transports: { console: { enabled: false } },
    });

    expect(logger.getLevel()).toBe('info');

    const status = logger.setLevel('debug', { ttlSeconds: 10 });
    expect(status.previousLevel).toBe('info');
    expect(status.currentLevel).toBe('debug');
    expect(status.revertsAt).not.toBeNull();
    expect(logger.getLevel()).toBe('debug');

    vi.advanceTimersByTime(10_000);
    expect(logger.getLevel()).toBe('info');
    expect(logger.getLevelStatus().revertsAt).toBeNull();
  });

  it('updates all registered loggers via setGlobalLevel', () => {
    const api = initLogger({
      serviceName: 'api-svc',
      minLevel: 'info',
      transports: { console: { enabled: false } },
    });
    const worker = initLogger({
      serviceName: 'worker-svc',
      minLevel: 'warn',
      transports: { console: { enabled: false } },
    });

    setGlobalLevel('debug');
    expect(api.getLevel()).toBe('debug');
    expect(worker.getLevel()).toBe('debug');
  });

  it('handles GET and POST /internal/logger/level via createLevelControlHandlers', () => {
    initLogger({
      serviceName: 'ctrl-api',
      minLevel: 'info',
      transports: { console: { enabled: false } },
    });

    const handlers = createLevelControlHandlers('ctrl-api');
    const makeRes = () => {
      const state: { statusCode: number; body: unknown } = { statusCode: 0, body: null };
      const res = {
        statusCode: 200,
        status(code: number) {
          state.statusCode = code;
          return res;
        },
        json(payload: unknown) {
          state.body = payload;
        },
      };
      return { res, state };
    };

    const getRes = makeRes();
    handlers.getLevelHandler({ headers: {} }, getRes.res);
    expect(getRes.state.statusCode).toBe(200);
    expect((getRes.state.body as { currentLevel: string }).currentLevel).toBe('info');

    const postBadRes = makeRes();
    handlers.postLevelHandler({ headers: {}, body: { level: 'invalid' } }, postBadRes.res);
    expect(postBadRes.state.statusCode).toBe(400);

    const postOkRes = makeRes();
    handlers.postLevelHandler(
      { headers: {}, body: { level: 'debug', ttlSeconds: 60 } },
      postOkRes.res,
    );
    expect(postOkRes.state.statusCode).toBe(200);
    expect((postOkRes.state.body as { currentLevel: string }).currentLevel).toBe('debug');
  });
});
