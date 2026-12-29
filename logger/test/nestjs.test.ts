import { describe, expect, it, vi } from 'vitest';
import {
  AwLoggerService,
  createAwLoggerModuleConfig,
  createLogContextInterceptor,
  getLogContext,
  initLogger,
} from '../src';

describe('NestJS adapter and context interceptor', () => {
  it('forwards NestJS LoggerService calls to @aw-utils/logger', async () => {
    const logger = initLogger({
      serviceName: 'nest-test-svc',
      minLevel: 'debug',
      transports: { console: { enabled: false } },
    });
    const infoSpy = vi.spyOn(logger, 'info');
    const warnSpy = vi.spyOn(logger, 'warn');
    const errorSpy = vi.spyOn(logger, 'error');

    const adapter = new AwLoggerService(logger);
    adapter.log('Server started', 'Bootstrap');
    adapter.warn('Slow query', 'Database');
    adapter.error('Unhandled error', 'Error: boom', 'TicketsController');

    expect(infoSpy).toHaveBeenCalledWith('Server started', undefined, { action: 'Bootstrap' });
    expect(warnSpy).toHaveBeenCalledWith('Slow query', undefined, { action: 'Database' });
    expect(errorSpy).toHaveBeenCalled();

    const cfg = createAwLoggerModuleConfig(logger);
    expect(cfg.exports).toContain(AwLoggerService);

    await adapter.onModuleDestroy();
  });

  it('binds req.user and correlationId inside AsyncLocalStorage via createLogContextInterceptor', () => {
    const interceptor = createLogContextInterceptor();
    const resHeaders: Record<string, string> = {};
    let capturedCtx: ReturnType<typeof getLogContext>;

    interceptor.intercept(
      {
        switchToHttp: () => ({
          getRequest: () => ({
            headers: { 'x-correlation-id': 'nest-corr-1' },
            method: 'POST',
            route: { path: '/api/v1/tickets' },
            user: { id: 42, tenantId: 7, deptId: 'DIRECT_TAX' },
          }),
          getResponse: () => ({
            statusCode: 201,
            setHeader: (k, v) => {
              resHeaders[k] = v;
            },
          }),
        }),
      },
      {
        handle: () => {
          capturedCtx = getLogContext();
          return 'ok';
        },
      },
    );

    expect(resHeaders['x-correlation-id']).toBe('nest-corr-1');
    expect(capturedCtx).toMatchObject({
      correlationId: 'nest-corr-1',
      tenantId: 7,
      userId: 42,
      deptId: 'DIRECT_TAX',
      action: 'POST /api/v1/tickets',
    });
  });
});
