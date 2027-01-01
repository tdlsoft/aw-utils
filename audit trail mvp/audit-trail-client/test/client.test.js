const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Set before the client is required, so the logger does not write into the project
process.env.LOG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-client-test-'));

const { createAuditTrailClient } = require('../dist');
const { logger } = require('../dist/loggerUtil');

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const event = {
  tenantId: 1,
  sourceType: 'API',
  resourceType: 'TICKET',
  resourceId: 'TKT-1',
  action: 'TICKET_STATUS_CHANGED',
  newValue: { status: 'DONE' },
};

const json = (body, status = 200) => () =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const refused = () => Promise.reject(new TypeError('fetch failed'));
// Never answers; rejects only when the client aborts, as the real fetch does
const hang = (url, { signal }) =>
  new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  });

// Replaces fetch and logger.error for the duration of one test
function setup(t, respond = json({}), config = {}) {
  const fetch = t.mock.method(globalThis, 'fetch', respond);
  const error = t.mock.method(logger, 'error', () => {});
  const client = createAuditTrailClient({
    baseUrl: 'http://audit.test',
    apiKey: 'test-key',
    serviceName: 'core-api',
    ...config,
  });
  const request = () => {
    const [url, init] = fetch.mock.calls[0].arguments;
    return { url, init, body: init.body && JSON.parse(init.body) };
  };
  const logged = () => error.mock.calls.map((call) => call.arguments);
  return { client, request, logged };
}

test('saveAuditTrail posts the event with headers and generated fields', async (t) => {
  const { client, request, logged } = setup(t);

  await client.saveAuditTrail(event);

  const { url, init, body } = request();
  assert.strictEqual(url, 'http://audit.test/api/v1/audit-trail-events');
  assert.strictEqual(init.method, 'POST');
  assert.strictEqual(init.headers['Content-Type'], 'application/json');
  assert.strictEqual(init.headers['x-api-key'], 'test-key');
  assert.match(body.eventUuid, UUID_V4);
  assert.strictEqual(body.serviceName, 'core-api');
  assert.strictEqual(new Date(body.occurredAt).toISOString(), body.occurredAt);
  assert.deepStrictEqual(body.newValue, { status: 'DONE' });
  assert.strictEqual(logged().length, 0);
});

test('trailing slashes are removed from baseUrl', async (t) => {
  const { client, request } = setup(t, json({}), { baseUrl: 'http://audit.test//' });

  await client.saveAuditTrail(event);

  assert.strictEqual(request().url, 'http://audit.test/api/v1/audit-trail-events');
});

test('values given on the event are kept', async (t) => {
  const { client, request } = setup(t, json({}), { getCorrelationId: () => 'from-config' });

  await client.saveAuditTrail({
    ...event,
    eventUuid: 'my-uuid',
    correlationId: 'from-event',
    occurredAt: '2026-01-02T03:04:05.000Z',
  });

  const { body } = request();
  assert.strictEqual(body.eventUuid, 'my-uuid');
  assert.strictEqual(body.correlationId, 'from-event');
  assert.strictEqual(body.occurredAt, '2026-01-02T03:04:05.000Z');
});

test('correlationId comes from getCorrelationId when the event has none', async (t) => {
  const { client, request } = setup(t, json({}), { getCorrelationId: () => 'from-config' });

  await client.saveAuditTrail(event);

  assert.strictEqual(request().body.correlationId, 'from-config');
});

test('saveAuditTrail returns the result from the service', async (t) => {
  const { client } = setup(t, json({ eventUuid: 'server-uuid', duplicate: true }));

  assert.deepStrictEqual(await client.saveAuditTrail(event), {
    accepted: true,
    eventUuid: 'server-uuid',
    duplicate: true,
  });
});

test('saveAuditTrail reports and logs a rejected event', async (t) => {
  const { client, logged } = setup(t, json({ errorCode: 'VALIDATION_ERROR' }, 400));

  const result = await client.saveAuditTrail({ ...event, eventUuid: 'u1' });

  assert.deepStrictEqual(result, { accepted: false, eventUuid: 'u1', errorCode: 'VALIDATION_ERROR' });
  const [[message, details]] = logged();
  assert.strictEqual(message, 'Audit trail service rejected event');
  assert.strictEqual(details.status, 400);
  assert.strictEqual(details.eventUuid, 'u1');
});

test('saveAuditTrail uses a default errorCode when the service sends none', async (t) => {
  const { client } = setup(t, json({}, 500));

  const result = await client.saveAuditTrail(event);

  assert.strictEqual(result.errorCode, 'AUDIT_SERVICE_ERROR');
});

for (const [name, respond] of [
  ['the connection fails', refused],
  ['the response is not JSON', () => Promise.resolve(new Response('<html>', { status: 502 }))],
]) {
  test(`saveAuditTrail does not throw when ${name}`, async (t) => {
    const { client, logged } = setup(t, respond);

    const result = await client.saveAuditTrail({ ...event, eventUuid: 'u1' });

    assert.deepStrictEqual(result, {
      accepted: false,
      eventUuid: 'u1',
      errorCode: 'AUDIT_SERVICE_UNREACHABLE',
    });
    assert.deepStrictEqual(logged().map(([message]) => message), [
      'Audit trail service unreachable during saveAuditTrail',
    ]);
  });
}

test('a timeout is logged with the event details', async (t) => {
  const { client, logged } = setup(t, hang, { timeoutMs: 10 });

  const result = await client.saveAuditTrail({ ...event, eventUuid: 'u1' });

  assert.strictEqual(result.errorCode, 'AUDIT_SERVICE_UNREACHABLE');
  assert.strictEqual(logged().length, 2);
  const [message, details, error] = logged()[0];
  assert.strictEqual(message, 'Audit trail service request timed out');
  assert.deepStrictEqual(details, {
    timeoutMs: 10,
    tenantId: 1,
    eventUuid: 'u1',
    action: 'TICKET_STATUS_CHANGED',
    resourceType: 'TICKET',
    resourceId: 'TKT-1',
    correlationId: undefined,
  });
  assert.strictEqual(error.name, 'AbortError');
});

test('saveAuditTrailBatch posts all events and returns the counts', async (t) => {
  const { client, request } = setup(t, json({ acceptedCount: 1, duplicateCount: 1 }));

  const result = await client.saveAuditTrailBatch([event, event]);

  assert.deepStrictEqual(result, { acceptedCount: 1, duplicateCount: 1 });
  const { url, body } = request();
  assert.strictEqual(url, 'http://audit.test/api/v1/audit-trail-events/batch');
  assert.strictEqual(body.events.length, 2);
  assert.notStrictEqual(body.events[0].eventUuid, body.events[1].eventUuid);
  assert.strictEqual(body.events[0].serviceName, 'core-api');
});

test('saveAuditTrailBatch reports and logs a rejected batch', async (t) => {
  const { client, logged } = setup(t, json({ errorCode: 'BATCH_TOO_LARGE' }, 413));

  const result = await client.saveAuditTrailBatch([event]);

  assert.deepStrictEqual(result, {
    acceptedCount: 0,
    duplicateCount: 0,
    accepted: false,
    errorCode: 'BATCH_TOO_LARGE',
  });
  assert.strictEqual(logged()[0][0], 'Audit trail service rejected batch');
});

test('saveAuditTrailBatch does not throw when the connection fails', async (t) => {
  const { client, logged } = setup(t, refused);

  const result = await client.saveAuditTrailBatch([event]);

  assert.strictEqual(result.accepted, false);
  assert.strictEqual(result.errorCode, 'AUDIT_SERVICE_UNREACHABLE');
  assert.strictEqual(logged().length, 1);
});

test('a batch timeout is logged with the batch details', async (t) => {
  const { client, logged } = setup(t, hang, { timeoutMs: 10 });

  await client.saveAuditTrailBatch([{ ...event, eventUuid: 'u1' }, { ...event, eventUuid: 'u2' }]);

  assert.deepStrictEqual(logged()[0][1], { timeoutMs: 10, batchSize: 2, eventUuids: ['u1', 'u2'] });
});

test('queryAuditTrail sends only the filters that have a value', async (t) => {
  const page = { events: [], totalCount: 0, pageNumber: 2, itemsPerPage: 20 };
  const { client, request } = setup(t, json(page));

  const result = await client.queryAuditTrail({
    tenantId: 1,
    resourceId: 'ENG-1/a b.pdf',
    pageNumber: 2,
    actorId: undefined,
    action: null,
  });

  assert.deepStrictEqual(result, page);
  const { url, init } = request();
  assert.strictEqual(init.method, 'GET');
  assert.deepStrictEqual(Object.fromEntries(new URL(url).searchParams), {
    tenantId: '1',
    resourceId: 'ENG-1/a b.pdf',
    pageNumber: '2',
  });
});

test('queryAuditTrail throws when the service returns an error', async (t) => {
  const { client } = setup(t, json({ errorCode: 'FORBIDDEN', message: 'Read scope required' }, 403));

  await assert.rejects(client.queryAuditTrail({ tenantId: 1 }), {
    message: 'queryAuditTrail failed (403): FORBIDDEN - Read scope required',
  });
});

test('queryAuditTrail throws when the connection fails', async (t) => {
  const { client } = setup(t, refused);

  await assert.rejects(client.queryAuditTrail({ tenantId: 1 }), { message: 'fetch failed' });
});

test('a query timeout is logged with the filters and rethrown', async (t) => {
  const { client, logged } = setup(t, hang, { timeoutMs: 10 });

  await assert.rejects(client.queryAuditTrail({ tenantId: 1 }), { name: 'AbortError' });
  assert.deepStrictEqual(logged()[0][1], { timeoutMs: 10, filters: { tenantId: 1 } });
});
