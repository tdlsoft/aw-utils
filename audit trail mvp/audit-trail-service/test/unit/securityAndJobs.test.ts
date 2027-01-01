import { auditEventSchema } from '../../src/schemas/auditEvent';
import { redactSensitiveFields } from '../../src/utils/sanitize';
import { buildMonthlyPartitionSpec } from '../../src/jobs/partitionManager';
import { findExpiredPartitionNames } from '../../src/jobs/archiveAuditTrail';

describe('PII & secret masking', () => {
  it('masks panNumber, aadhaar, gstin, authorization, and raw JWT/Bearer values', () => {
    const masked = redactSensitiveFields({
      panNumber: 'ABCDE1234F',
      aadhaar: '1234-5678-9012',
      gstin: '27AAAAA0000A1Z5',
      authorization: 'Bearer secret123',
      nested: {
        note: 'token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.sig123456',
        safe: 'ok',
      },
    });

    expect(masked?.panNumber).toBe('[REDACTED]');
    expect(masked?.aadhaar).toBe('[REDACTED]');
    expect(masked?.gstin).toBe('[REDACTED]');
    expect(masked?.authorization).toBe('[REDACTED]');
    const nested = masked?.nested as Record<string, unknown>;
    expect(nested.note).toBe('token [REDACTED]');
    expect(nested.safe).toBe('ok');
  });
});

describe('Schema validation & lifecycle helpers', () => {
  it('rejects non-UPPER_SNAKE_CASE resourceType', () => {
    const res = auditEventSchema.safeParse({
      eventUuid: '7d444840-9dc0-11d1-b245-5ffdce74fad2',
      tenantId: 1,
      serviceName: 'core-api',
      sourceType: 'API',
      action: 'TICKET_UPDATED',
      resourceType: 'ticket',
      resourceId: 'T-1',
      occurredAt: '2026-12-28T10:00:00Z',
    });
    expect(res.success).toBe(false);
  });

  it('builds safe monthly partition specs and selects only expired partitions', () => {
    const spec = buildMonthlyPartitionSpec(new Date('2026-12-15T00:00:00Z'));
    expect(spec).toEqual({
      tableName: 'audit_trail_2026_12',
      fromIso: '2026-12-01 00:00:00+00',
      toIso: '2027-01-01 00:00:00+00',
    });

    const expired = findExpiredPartitionNames(
      ['audit_trail_default', 'audit_trail_2020_01', 'audit_trail_2026_12', 'audit_trail_2027_01'],
      '2026_01'
    );
    expect(expired).toEqual(['audit_trail_2020_01']);
  });
});
