import { describe, expect, it } from 'vitest';
import {
  CORRELATION_ID_HEADER,
  createExpressLogMiddleware,
  getLogContext,
  getOutboundCorrelationHeaders,
  runWithLogContext,
} from '../src';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('AsyncLocalStorage context isolation', () => {
  it('isolates concurrent async execution chains without mixing context', async () => {
    const results: Array<{ req: string; userId?: string | number; deptId?: string; correlationId?: string }> = [];

    const reqA = runWithLogContext(
      { correlationId: 'req-A', userId: 12, deptId: 'DIRECT_TAX', action: 'POST /api/tickets' },
      async () => {
        await delay(20);
        const ctx1 = getLogContext();
        results.push({ req: 'A1', userId: ctx1?.userId, deptId: ctx1?.deptId, correlationId: ctx1?.correlationId });
        await delay(15);
        const ctx2 = getLogContext();
        results.push({ req: 'A2', userId: ctx2?.userId, deptId: ctx2?.deptId, correlationId: ctx2?.correlationId });
      },
    );

    const reqB = runWithLogContext(
      { correlationId: 'req-B', userId: 42, deptId: 'AUDIT', action: 'POST /api/tickets' },
      async () => {
        await delay(5);
        const ctx1 = getLogContext();
        results.push({ req: 'B1', userId: ctx1?.userId, deptId: ctx1?.deptId, correlationId: ctx1?.correlationId });
        await delay(25);
        const ctx2 = getLogContext();
        results.push({ req: 'B2', userId: ctx2?.userId, deptId: ctx2?.deptId, correlationId: ctx2?.correlationId });
      },
    );

    await Promise.all([reqA, reqB]);

    const aEntries = results.filter((r) => r.req.startsWith('A'));
    const bEntries = results.filter((r) => r.req.startsWith('B'));

    expect(aEntries).toHaveLength(2);
    expect(bEntries).toHaveLength(2);
    for (const entry of aEntries) {
      expect(entry.userId).toBe(12);
      expect(entry.deptId).toBe('DIRECT_TAX');
      expect(entry.correlationId).toBe('req-A');
    }
    for (const entry of bEntries) {
      expect(entry.userId).toBe(42);
      expect(entry.deptId).toBe('AUDIT');
      expect(entry.correlationId).toBe('req-B');
    }
  });

  it('express middleware extracts or generates x-correlation-id and exposes outbound headers', () => {
    const middleware = createExpressLogMiddleware();
    const responseHeaders: Record<string, string> = {};
    let capturedCorrelationId: string | undefined;
    let outboundHeaders: Record<string, string> = {};

    middleware(
      {
        headers: { [CORRELATION_ID_HEADER]: 'trace-999' },
        method: 'POST',
        path: '/api/items',
      },
      {
        statusCode: 200,
        setHeader: (name, value) => {
          responseHeaders[name] = value;
        },
      },
      () => {
        capturedCorrelationId = getLogContext()?.correlationId;
        outboundHeaders = getOutboundCorrelationHeaders();
      },
    );

    expect(responseHeaders[CORRELATION_ID_HEADER]).toBe('trace-999');
    expect(capturedCorrelationId).toBe('trace-999');
    expect(outboundHeaders).toEqual({ 'x-correlation-id': 'trace-999' });
  });
});
