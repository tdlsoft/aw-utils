import { describe, expect, it } from 'vitest';
import { formatEcsJsonLog, formatPrimaryLog } from '../src/formatters';
import { LogEntry } from '../src/types';

describe('Log formatters', () => {
  const sampleEntry: LogEntry = {
    timestamp: new Date('2026-12-15T13:20:05.112Z'),
    level: 'error',
    serviceName: 'core-api',
    environment: 'production',
    message: 'Failed to link Form 16 attachment from NAS',
    context: {
      correlationId: 'req-A',
      action: 'CREATE_ITEM',
    },
    http: {
      method: 'POST',
      path: '/api/tickets',
      statusCode: 500,
      durationMs: 42,
      ipAddress: '10.20.1.44',
    },
    error: {
      name: 'Error',
      message: 'ECONNREFUSED 192.168.10.25:445',
      code: 'NAS_UNREACHABLE',
      stack: 'Error: ECONNREFUSED\n    at NasClient.stat (nas.ts:12:5)',
    },
    data: { engagementId: 'ENG-502' },
  };

  it('formats primary text + JSON log line with context header and stack trace', () => {
    const line = formatPrimaryLog(sampleEntry);

    expect(line).toContain('[error]');
    expect(line).toContain('(core-api | req-A | action:CREATE_ITEM):');
    expect(line).toContain('Failed to link Form 16 attachment from NAS');
    expect(line).toContain('"engagementId":"ENG-502"');
    expect(line).toContain('at NasClient.stat');
  });

  it('formats ELK-ready ECS JSON log with standard ECS fields', () => {
    const raw = formatEcsJsonLog(sampleEntry);
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    expect(parsed['@timestamp']).toBe('2026-12-15T13:20:05.112Z');
    expect(parsed['log.level']).toBe('ERROR');
    expect(parsed['service.name']).toBe('core-api');
    expect(parsed['service.environment']).toBe('production');
    expect(parsed['trace.id']).toBe('req-A');
    expect(parsed.context).toEqual({ action: 'CREATE_ITEM' });
    expect(parsed['http.response.status_code']).toBe(500);
    expect(parsed['error.code']).toBe('NAS_UNREACHABLE');
    expect(parsed['error.stack_trace']).toContain('NasClient.stat');
    expect(parsed.metadata).toEqual({ engagementId: 'ENG-502' });
  });

  it('prints data.module as a filename prefix and removes duplicate from trailing JSON', () => {
    const entryWithModule: LogEntry = {
      ...sampleEntry,
      data: { module: 'smartNotifier.service.js', engagementId: 'ENG-502' },
    };
    const line = formatPrimaryLog(entryWithModule);
    expect(line).toContain('): smartNotifier.service.js: Failed to link Form 16');
    expect(line).not.toContain('"module":"smartNotifier.service.js"');
    expect(line).toContain('"engagementId":"ENG-502"');
  });
});
