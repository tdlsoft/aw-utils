import crypto from 'crypto';
import request from 'supertest';
import { createAuditTrailClient } from '../../../audit-trail-client/src/index';
import { createApp } from '../../src/app';
import { sequelize } from '../../src/database/sequelize';

const WRITE_KEY = 'aw_write_dev_core_api_key';
const READ_KEY = 'aw_read_dev_admin_key';

describe('Audit Trail Service HTTP Integration (E2E)', () => {
  const app = createApp();

  afterAll(async () => {
    await sequelize.close();
  });

  it('GET /health/live and GET /health/ready return 200 OK', async () => {
    const liveRes = await request(app).get('/health/live');
    expect(liveRes.status).toBe(200);
    expect(liveRes.body.status).toBe('ok');
    expect(liveRes.headers['x-correlation-id']).toBeDefined();

    const readyRes = await request(app).get('/health/ready');
    expect(readyRes.status).toBe(200);
    expect(readyRes.body).toMatchObject({ status: 'ok', database: 'connected' });
  });

  it('enforces 401 Unauthorized when x-api-key is missing or invalid', async () => {
    const missingRes = await request(app).get('/api/v1/audit-trail-events?tenantId=1');
    expect(missingRes.status).toBe(401);
    expect(missingRes.body.errorCode).toBe('UNAUTHORIZED');

    const invalidRes = await request(app)
      .get('/api/v1/audit-trail-events?tenantId=1')
      .set('x-api-key', 'totally_invalid_key');
    expect(invalidRes.status).toBe(401);
    expect(invalidRes.body.errorCode).toBe('UNAUTHORIZED');
  });

  it('records single event (201), handles duplicate idempotency (200), and queries it (200)', async () => {
    const eventUuid = crypto.randomUUID();
    const occurredAt = '2026-12-22T12:00:00Z';

    const payload = {
      eventUuid,
      tenantId: 1,
      serviceName: 'core-api',
      sourceType: 'API',
      actorId: 'test-user',
      actorRole: 'ADMIN',
      action: 'INTEGRATION_TEST_CREATED',
      resourceType: 'TICKET',
      resourceId: `TKT-${eventUuid.slice(0, 6)}`,
      newValue: { status: 'OPEN', token: 'should-redact' },
      occurredAt,
    };

    const createRes = await request(app)
      .post('/api/v1/audit-trail-events')
      .set('x-api-key', WRITE_KEY)
      .set('x-correlation-id', 'test-corr-123')
      .send(payload);

    expect(createRes.status).toBe(201);
    expect(createRes.headers['x-correlation-id']).toBe('test-corr-123');
    expect(createRes.body).toEqual({
      accepted: true,
      eventUuid,
      duplicate: false,
    });

    const dupRes = await request(app)
      .post('/api/v1/audit-trail-events')
      .set('x-api-key', WRITE_KEY)
      .send(payload);

    expect(dupRes.status).toBe(200);
    expect(dupRes.body).toEqual({
      accepted: true,
      eventUuid,
      duplicate: true,
    });

    const queryRes = await request(app)
      .get(`/api/v1/audit-trail-events?tenantId=1&resourceId=${payload.resourceId}`)
      .set('x-api-key', READ_KEY);

    expect(queryRes.status).toBe(200);
    expect(queryRes.body.totalCount).toBe(1);
    expect(queryRes.body.events[0].eventUuid).toBe(eventUuid);
    expect(queryRes.body.events[0].newValue.token).toBe('[REDACTED]');
  });

  it('records bulk batch events (201) and counts duplicates on retry', async () => {
    const id1 = crypto.randomUUID();
    const id2 = crypto.randomUUID();
    const batchPayload = {
      events: [
        {
          eventUuid: id1,
          tenantId: 1,
          serviceName: 'nas-scanner',
          sourceType: 'CONNECTOR',
          actorId: '43',
          actorRole: 'ARTICLE',
          action: 'FILE_UPLOADED',
          resourceType: 'DOCUMENT',
          resourceId: `DOC-${id1.slice(0, 6)}`,
          occurredAt: '2026-12-22T12:10:00Z',
        },
        {
          eventUuid: id2,
          tenantId: 1,
          serviceName: 'excel-reader',
          sourceType: 'CONNECTOR',
          actorId: '44',
          actorRole: 'ARTICLE',
          action: 'EXCEL_IMPORTED',
          resourceType: 'DOCUMENT',
          resourceId: `DOC-${id2.slice(0, 6)}`,
          occurredAt: '2026-12-22T12:11:00Z',
        },
      ],
    };

    const res1 = await request(app)
      .post('/api/v1/audit-trail-events/batch')
      .set('x-api-key', WRITE_KEY)
      .send(batchPayload);

    expect(res1.status).toBe(201);
    expect(res1.body).toEqual({ acceptedCount: 2, duplicateCount: 0 });

    const res2 = await request(app)
      .post('/api/v1/audit-trail-events/batch')
      .set('x-api-key', WRITE_KEY)
      .send(batchPayload);

    expect(res2.status).toBe(201);
    expect(res2.body).toEqual({ acceptedCount: 0, duplicateCount: 2 });
  });

  it('rejects entire batch with 400 VALIDATION_ERROR and inserts zero rows if any item is invalid', async () => {
    const validUuid = crypto.randomUUID();
    const resourceId = `ROLLBACK-${validUuid.slice(0, 6)}`;

    const badBatch = {
      events: [
        {
          eventUuid: validUuid,
          tenantId: 1,
          serviceName: 'core-api',
          sourceType: 'API',
          action: 'TICKET_CREATED',
          resourceType: 'TICKET',
          resourceId,
          occurredAt: '2026-12-22T12:15:00Z',
        },
        {
          eventUuid: 'not-a-uuid',
          tenantId: 1,
          serviceName: 'core-api',
          sourceType: 'API',
          action: 'invalid_lowercase',
          resourceType: 'TICKET',
          resourceId: 'BAD-1',
          occurredAt: '2026-12-22T12:15:00Z',
        },
      ],
    };

    const res = await request(app)
      .post('/api/v1/audit-trail-events/batch')
      .set('x-api-key', WRITE_KEY)
      .send(badBatch);

    expect(res.status).toBe(400);
    expect(res.body.errorCode).toBe('VALIDATION_ERROR');

    // Verify the valid item in the rejected batch was NOT inserted
    const checkRes = await request(app)
      .get(`/api/v1/audit-trail-events?tenantId=1&resourceId=${resourceId}`)
      .set('x-api-key', READ_KEY);

    expect(checkRes.status).toBe(200);
    expect(checkRes.body.totalCount).toBe(0);
  });

 
  it('returns 400 INVALID_QUERY when tenantId is missing and supports correlationId/date filters', async () => {
    const missingTenant = await request(app)
      .get('/api/v1/audit-trail-events')
      .set('x-api-key', READ_KEY);

    expect(missingTenant.status).toBe(400);
    expect(missingTenant.body.errorCode).toBe('INVALID_QUERY');

    const eventUuid = crypto.randomUUID();
    const correlationId = `corr-${eventUuid.slice(0, 8)}`;

    await request(app)
      .post('/api/v1/audit-trail-events')
      .set('x-api-key', WRITE_KEY)
      .send({
        eventUuid,
        tenantId: 1,
        serviceName: 'core-api',
        sourceType: 'SYSTEM',
        action: 'FILTER_CHECK',
        resourceType: 'TICKET',
        resourceId: 'TKT-FILTER',
        correlationId,
        occurredAt: '2026-12-22T12:20:00Z',
      });

    const filtered = await request(app)
      .get(
        `/api/v1/audit-trail-events?tenantId=1&correlationId=${correlationId}&fromDate=2026-12-22T12:00:00Z&toDate=2026-12-22T13:00:00Z`
      )
      .set('x-api-key', READ_KEY);

    expect(filtered.status).toBe(200);
    expect(filtered.body.totalCount).toBe(1);
    expect(filtered.body.events[0].correlationId).toBe(correlationId);
  });

  it('enforces DB-level immutability (audit_service_role cannot UPDATE or DELETE)', async () => {
    await expect(sequelize.query('DELETE FROM audit_trail')).rejects.toThrow(
      /permission denied/i
    );
    await expect(
      sequelize.query('UPDATE audit_trail SET action = $1', {
        bind: ['TAMPERED'],
      })
    ).rejects.toThrow(/permission denied/i);
  });

  it('client returns non-blocking AUDIT_SERVICE_UNREACHABLE fallback when service is down', async () => {
    const unreachableClient = createAuditTrailClient({
      baseUrl: 'http://127.0.0.1:59999',
      apiKey: WRITE_KEY,
      serviceName: 'core-api',
      timeoutMs: 300,
      logger: { error: jest.fn() },
    });

    const result = await unreachableClient.saveAuditTrail({
      tenantId: 1,
      sourceType: 'API',
      resourceType: 'TICKET',
      resourceId: 'TKT-DOWN',
      action: 'NON_BLOCKING_CHECK',
    });

    expect(result.accepted).toBe(false);
    if (!result.accepted) {
      expect(result.errorCode).toBe('AUDIT_SERVICE_UNREACHABLE');
    }
    expect(result.eventUuid).toBeDefined();
  });
});
