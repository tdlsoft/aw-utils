# **Technical Design Document**

**Independent Audit Trail Service & Client**

**Version: 1.0**

***Prepared by***

**Appwizer Solutions**

#  

**17 December 2026**

# 

# **Document History**

 

| Version | Date | Description | Prepared By |
| :---- | :---- | :---- | :---- |
| 1.0 | 18-Dec-2026 | Initial Draft | Ashwini L Varad K |

 

#  

# 

A standalone, **domain-agnostic Audit Trail system** split into two clean parts:

1\. **\`audit-trail-service\`** — An independent REST API service that alone owns and writes to the Audit Trail PostgreSQL database.

2\. **\`@aw-utils/audit-trail-client\`** — A lightweight npm client package installed in Node.js/TypeScript apps and connectors so they can publish audit events without touching the database or knowing whether the transport is REST or a Message Queue.

1. # **Architecture & Scalability (REST Today → Message Queue Later)**

![][image1]

[*Figure 1\. Architecture Diagram*](https://drive.google.com/file/d/17lJBwI3qtT7m6-mVGXgAJBZIU1zR6pYZ/view?usp=sharing)

2. # **Module Responsibilities** 

| Module | What It Owns | What It Never Does |
| :---- | :---- | :---- |
| **Connectors & Host Apps** (Core App, connectors, ticketing app etc.) | Captures business facts (actorId, action, resourceType, resourceId, oldValue, newValue) and calls saveAuditTrail(...) function in the audit-trail-client. | Never connects to AuditTrail DB; never knows whether transport is REST or a Message Queue. |
| **Audit Client (\`@aw-utils/audit-trail-client\`)** | Generates eventUuid and occurredAt, attaches serviceName, pulls correlationId (if available from @aw-utils/logger context), sends x-api-key, and calls REST or a Message Queue (Future). | Never connects to PostgreSQL; never stores business state. |
| **Audit Trail Service (\`audit-trail-service\`)** | Validates API key & scopes, enforces rate/batch limits, validates payload, writes to audit\_trail (ON CONFLICT (event\_uuid) DO NOTHING), and serves GET search queries. Periodically archives \+ deletes the audit trail | Never runs host business logic; never updates or deletes audit rows. |
| **Audit PostgreSQL DB** | Stores immutable, append-only audit\_trail rows (time-partitioned on occurred\_at for long-term retention). | Never grants UPDATE or DELETE privileges to the service role. |

3. # **Database Design (1 Append-Only Table)**

All audit history is stored in **one table**: audit\_trail.

```sql

CREATE TABLE audit_trail (
  id             bigint GENERATED ALWAYS AS IDENTITY,
  event_uuid     uuid NOT NULL,
  tenant_id      bigint NOT NULL,
  service_name   text NOT NULL,  
  source_type    text NOT NULL, -- (Example: 'UI', 'API', 'CONNECTOR', 'SYSTEM')
  resource_type  text NOT NULL,
  resource_id    text NOT NULL,
  actor_id       text NULL,
  actor_role     text NULL,
  action         text NOT NULL,
  old_value      jsonb NULL,
  new_value      jsonb NULL,
  metadata       jsonb NOT NULL DEFAULT '{}',
  correlation_id text NULL,
  occurred_at    timestamptz NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id, occurred_at),
  UNIQUE (event_uuid, occurred_at)
) PARTITION BY RANGE (occurred_at);

CREATE INDEX idx_audit_tenant_resource ON audit_trail (tenant_id, resource_type, resource_id, occurred_at DESC);
CREATE INDEX idx_audit_tenant_actor    ON audit_trail (tenant_id, actor_id, occurred_at DESC);
CREATE INDEX idx_audit_correlation     ON audit_trail (correlation_id) WHERE correlation_id IS NOT NULL;

```

## **Key Database Rules**

1\. **Immutability:** The PostgreSQL role used by audit-trail-service is granted **only \`INSERT\` and \`SELECT\`** on audit\_trail (UPDATE and DELETE are revoked).

2\. **Idempotency:** UNIQUE (event\_uuid, occurred\_at) ensures retries or queue redeliveries never create duplicate records (ON CONFLICT DO NOTHING).

3\. **Partitioning & Retention:** Range partitioning by month/year on occurred\_at keeps queries fast even across 7–8 years of CA compliance history. Create upcoming partitions automatically ahead of time (e.g., via pg\_partman or a scheduled job) and include a DEFAULT safety partition so inserts never fail at month/year boundaries.

4\. **No Raw Secrets / Sensitive PII:** Never store raw passwords, JWT tokens, or full sensitive credentials inside old\_value / new\_value (mask them or record "\[CHANGED\]").

Audit trails use a **structured JSON / relational format** (not plain text) so compliance dashboards can filter, diff, and export events reliably:

1\. **Who:** actorId, actorRole, sourceType (UI \| API \| CONNECTOR \| SYSTEM)

2\. **What:** action, resourceType, resourceId

3\. **Changes:** oldValue (JSONB diff), newValue (JSONB diff)

4\. **When:** occurredAt (UTC from source) \+ createdAt (DB insert time)

5\. **Where / Trace:** tenantId, serviceName, correlationId, metadata (deptId, ipAddress, etc.)

6\. **Idempotency:** eventUuid (UUID)

4. # **Client Package (\`@aw-utils/audit-trail-client\`) — Functions & Payloads**

```sh
npm install @aw-utils/audit-trail-client
```

## **4.1 createauditTrailClient(config)**

Initializes the client once at app/connector startup using environment configuration.

```js
import { createAuditTrailClient } from '@aw-utils/audit-trail-client';

export const auditTrailClient = createAuditTrailClient({
  baseUrl: process.env.AUDIT_SERVICE_URL!, // e.g. "https://audittrail.internal"
  apiKey: process.env.AUDIT_API_KEY!,      // Scoped service key
  serviceName: 'core-api',
  timeoutMs: 3000,
});
```

## **4.2 saveAuditTrail (single activity)**

Records a single business/compliance event.

**Input Payload:**

```js
auditTrailClient.saveAuditTrail({
  tenantId: 1,
  sourceType: 'UI',
  resourceType: 'TICKET',
  resourceId: 'TKT-1004',
  actorId: '12',
  actorRole: 'TEAM_LEAD',
  action: 'TICKET_STATUS_CHANGED',
    oldValue: { customStatus: 'IN_REVIEW' },
  newValue: { customStatus: 'DONE', resolution: 'Approved by Partner' },
  metadata: {
    deptId: 'DIRECT_TAX',
    engagementId: 'ENG-501',
    ipAddress: '10.20.1.44',
  },
}).then(() => logger.debug(`created system audit log for save / ticket`)).catch(err => {
   logger.error(`Failed to create system audit log for ticket`, err);
});
```

**Demo Output:**

```json
{
  "accepted": true,
  "eventUuid": "7d444840-9dc0-11d1-b245-5ffdce74fad2",
  "duplicate": false
}
```

## **4.3 saveAuditTrailBatch (multiple activities)**

Records up to **500 events** in a single call (ideal for NAS Scanner, Excel Reader, or bulk template instantiation).

**Input Payload:**

```js
auditTrailClient.saveAuditTrailBatch([
  {
    tenantId: 1,
    sourceType: 'CONNECTOR',
    actorId: '43',
    actorRole: 'ARTICLE',
    action: 'FILE_UPLOADED',
    resourceType: 'DOCUMENT',
    resourceId: 'ENG-502/Sharma_Form16_FY2526.pdf',
    newValue: { fileName: 'Sharma_Form16_FY2526.pdf', storageProvider: 'NAS' },
    metadata: { deptId: 'DIRECT_TAX', ticketKey: 'TKT-1010' },
  },
  {
    tenantId: 1,
    sourceType: 'CONNECTOR',
    actorId: '43',
    actorRole: 'ARTICLE',
    action: 'FILE_UPLOADED',
    resourceType: 'DOCUMENT',
    resourceId: 'ENG-502/Sharma_AIS_FY2526.pdf',
    newValue: { fileName: 'Sharma_AIS_FY2526.pdf', storageProvider: 'NAS' },
    metadata: { deptId: 'DIRECT_TAX', ticketKey: 'TKT-1010' },
  },
]).then(() => logger.debug(`created system audit log for save / ticket`)).catch(err => {
   logger.error(`Failed to create system audit log for ticket`, err);
});
```

**Demo Output:**

```json
{
  "acceptedCount": 2,
  "duplicateCount": 0
}
```

## **4.4 queryAuditTrail(filters)**

Queries audit history for admin/compliance dashboards (requires a READ-scoped API key).

**Input Payload:**

```js
const history = await auditTrailClient.queryAuditTrail({
  tenantId: 1,
  resourceType: 'TICKET',
  resourceId: 'TKT-1004',
  fromDate: '2026-12-01T00:00:00Z',
  toDate: '2026-12-31T23:59:59Z',
  pageNumber: 1,
  itemsPerPage: 20,
});
```

**Demo Output:**

```json
{
  "events": [
    {
      "eventUuid": "7d444840-9dc0-11d1-b245-5ffdce74fad2",
      "tenantId": 1,
      "serviceName": "core-api",
      "sourceType": "UI",
      "actorId": "12",
      "actorRole": "TEAM_LEAD",
      "action": "TICKET_STATUS_CHANGED",
      "resourceType": "TICKET",
      "resourceId": "TKT-1004",
      "oldValue": { "customStatus": "IN_REVIEW" },
      "newValue": { "customStatus": "DONE", "resolution": "Approved by Partner" },
      "metadata": { "deptId": "DIRECT_TAX", "engagementId": "ENG-501" },
      "correlationId": "req-55c12e88",
      "occurredAt": "2026-12-16T10:15:00Z",
      "createdAt": "2026-12-16T10:15:00Z"
    }
  ],
  "totalCount": 1,
  "pageNumber": 1,
  "itemsPerPage": 20
}
```

5. # **Audit Trail Service (\`audit-trail-service\`) — REST API Contracts**

## **Security & Overload Controls**

1\. **Authentication:** Every request must include x-api-key: \<service\_key\>.

2\. **Key Storage & Scoping:**

1. **Where Keys Live:** In Phase 1, audit-trail-service loads API key hashes (SHA-256) and their scopes from environment/config JSON (moving to an audit\_api\_keys table later if dynamic key rotation UI is needed).

2. **Write-Only Keys** (given to connectors like NAS Scanner, Excel Reader): allowed POST only, locked to their serviceName and allowed tenantIds.

3. **Read Keys** (given to Admin / Compliance UI): allowed GET /api/v1/audit-trail-events.

3\. **Limits:** Max **500 events** per batch, max **1 MB** request body, per-key rate limiting (429 Too Many Requests).

## **5.1 POST /api/v1/audit-trail-events — Record Single Event**

**Headers:** Content-Type: application/json, x-api-key: \<key\>

**Required Fields:** eventUuid, tenantId, serviceName, sourceType, action, resourceType, resourceId, and occurredAt are required in the REST body (@aw-utils/audit-trail-client auto-generates eventUuid and occurredAt for callers).

**Request Body:**

```json
{
  "eventUuid": "7d444840-9dc0-11d1-b245-5ffdce74fad2",
  "tenantId": 1,
  "serviceName": "core-api",
  "sourceType": "UI",
  "actorId": "12",
  "actorRole": "TEAM_LEAD",
  "action": "TICKET_STATUS_CHANGED",
  "resourceType": "TICKET",
  "resourceId": "TKT-1004",
  "oldValue": { "customStatus": "IN_REVIEW" },
  "newValue": { "customStatus": "DONE", "resolution": "Approved by Partner" },
  "metadata": { "deptId": "DIRECT_TAX", "engagementId": "ENG-501" },
  "correlationId": "req-55c12e88",
  "occurredAt": "2026-12-16T10:15:00Z"
}
```

**Responses:**

1\. 201 Created: { "accepted": true, "eventUuid": "7d444840-...", "duplicate": false }

2\. 200 OK (if eventUuid already exists): { "accepted": true, "eventUuid": "7d444840-...", "duplicate": true }

3\. 400 Bad Request: Missing/invalid required fields

4\. 401 Unauthorized / 403 Forbidden: Invalid or unscoped API key

5\. 429 Too Many Requests: Rate limit exceeded

## **5.2 POST /api/v1/audit-trail-events/batch — Record Bulk Events**

**Headers:** Content-Type: application/json, x-api-key: \<key\>

**Atomicity:** All-or-nothing transaction — if any item in the batch fails validation, the entire batch is rejected with 400 Bad Request and zero rows are inserted.

**Request Body:**

```json
{
  "events": [
    {
      "eventUuid": "8a111111-0000-4000-8000-000000000001",
      "tenantId": 1,
      "serviceName": "nas-scanner",
      "sourceType": "CONNECTOR",
      "actorId": "43",
      "actorRole": "ARTICLE",
      "action": "FILE_UPLOADED",
      "resourceType": "DOCUMENT",
      "resourceId": "ENG-502/Sharma_Form16_FY2526.pdf",
      "newValue": { "fileName": "Sharma_Form16_FY2526.pdf", "storageProvider": "NAS" },
      "metadata": { "deptId": "DIRECT_TAX", "ticketKey": "TKT-1010" },
      "occurredAt": "2026-12-16T10:20:00Z"
    }
  ]
}
```

**Response (\`201 Created\`):**

```json
{
  "acceptedCount": 1,
  "duplicateCount": 0
}
```

## **5.3 GET /api/v1/audit-trail-events — Query Audit Trail**

**Headers:** x-api-key: \<read\_key\>

**Default Sort Order:** Newest first (ORDER BY occurred\_at DESC, id DESC).

**Query Parameters:**

| Parameter | Required | Default | Description |
| :---- | :---- | :---- | :---- |
| tenantId | Yes | — | Organization / tenant ID |
| resourceType | No | — | e.g. TICKET, DOCUMENT, ENGAGEMENT |
| resourceId | No | — | e.g. TKT-1004, ENG-502 |
| actorId | No | — | User or system actor ID |
| action | No | — | e.g. TICKET\_STATUS\_CHANGED, FILE\_UPLOADED |
| serviceName | No | — | e.g. core-api, nas-scanner |
| correlationId | No | — | Trace ID from @aw-utils/logger |
| fromDate / toDate | No | — | ISO-8601 UTC range filter on occurred\_at |
| pageNumber | No | 1 | Page index (\>= 1\) |
| itemsPerPage | No | 20 | Page size (1–100) |

**Example Request:**

| GET /api/v1/audit-trail-events?tenantId=1\&resourceType=TICKET\&resourceId=TKT-1004\&pageNumber=1\&itemsPerPage=20 x-api-key: aw\_read\_live\_987654321 |
| :---- |

**Response (\`200 OK\`):**

```json
{
  "events": [
    {
      "eventUuid": "7d444840-9dc0-11d1-b245-5ffdce74fad2",
      "tenantId": 1,
      "serviceName": "core-api",
      "sourceType": "UI",
      "actorId": "12",
      "actorRole": "TEAM_LEAD",
      "action": "TICKET_STATUS_CHANGED",
      "resourceType": "TICKET",
      "resourceId": "TKT-1004",
      "oldValue": { "customStatus": "IN_REVIEW" },
      "newValue": { "customStatus": "DONE", "resolution": "Approved by Partner" },
      "metadata": { "deptId": "DIRECT_TAX", "engagementId": "ENG-501" },
      "correlationId": "req-55c12e88",
      "occurredAt": "2026-12-16T10:15:00Z",
      "createdAt": "2026-12-16T10:15:00Z"
    }
  ],
  "totalCount": 1,
  "pageNumber": 1,
  "itemsPerPage": 20
}
```

**Error Responses (\`400\` / \`401\` / \`403\`):**

```json
{
  "errorCode": "INVALID_QUERY",
  "message": "tenantId is required"
}
```

## **5.4 GET /health — Service Health Check**

**Example Request:**

| GET /health |
| :---- |

**Response (\`200 OK\`):**

```json
{
  "status": "ok",
  "database": "connected",
  "uptimeSeconds": 14820
}
```

**Response (\`503 Service Unavailable\`):**

```json
{
  "status": "degraded",
  "database": "unreachable"
}
```

## **5.5 Standard Error Response Format (400, 401, 403, 429\)**

```json
{
  "errorCode": "VALIDATION_ERROR",
  "message": "events batch cannot exceed 500 items",
  "details": [
    { "field": "events", "issue": "Array length 620 exceeds max 500" }
  ]
}
```

6. # **Audit Format, Security Measures & Conventions**

## **6.2 Security Measures**

1\. **Zero Direct DB Access:** Only audit-trail-service connects to the Audit DB — connectors never receive DB credentials.

2\. **DB-Level Immutability:** The service's PostgreSQL role only has INSERT and SELECT privileges (UPDATE and DELETE are revoked).

3\. **Scoped \`x-api-key\` Access:**

4. **Write-only keys** for connectors (NAS Scanner, O365, Winman) — they can POST events but cannot GET/read other data.

5. **Read keys** for Admin/Compliance UI (GET queries).

6. Keys are bound to their allowed serviceName and tenantId.

4\. **Tenant Isolation:** Every POST and GET enforces tenantId.

5\. **PII & Secret Masking:** Passwords, tokens, and sensitive credentials are never stored in oldValue/newValue (masked as "\[REDACTED\]" or "\[CHANGED\]").

6\. **Overload & Abuse Protection:** Max 500 events/batch, 1 MB body limit, HTTPS in transit, and per-key rate limiting (429 Too Many Requests).

## **6.3 Mandatory Audit Conventions**

1\. **Append-Only History:** Never update or delete an audit row; corrections or reversals are logged as a new event.

2\. **Consistent \`UPPER\_SNAKE\_CASE\` Naming:**

7. action: VERB\_NOUN (e.g., TICKET\_STATUS\_CHANGED, FILE\_UPLOADED, GATE\_APPROVED).

8. resourceType: singular noun (e.g., TICKET, DOCUMENT, ENGAGEMENT, CLIENT).

3\. **Diff-Only \`oldValue\` / \`newValue\`:** Store only the fields that changed, not the entire database row.

4\. **Client-Generated \`eventUuid\` \+ UTC \`occurredAt\`:** Guarantees accurate timelines and prevents duplicate rows on retries.

5\. **Cross-Trace via \`correlationId\`:** Always carry correlationId from @aw-utils/logger so any audit record can be traced back to technical logs.

7. # **Failure Handling (Unreachable Audit Service)**

1\. **Best-Effort / Non-Blocking Policy:** If audit-trail-service is temporarily unreachable or times out during a REST call, @aw-utils/audit-trail-client **must not block or fail the business operation**.

2\. **Error Logging & Fallback Return:** It catches HTTP/timeout errors internally, logs an \[error\] entry via **\`@aw-utils/logger\`** with the error stack and context (correlationId, eventUuid, action, resourceType, resourceId), and returns a non-throwing failure object so the host application's business action proceeds (callers do not need try/catch):

| {   "accepted": false,   "eventUuid": "7d444840-9dc0-11d1-b245-5ffdce74fad2",   "errorCode": "AUDIT\_SERVICE\_UNREACHABLE" } |
| :---- |

8. # **Why This Architecture Scales Without Rewriting Connectors**

1\. **Zero DB Coupling:** Connectors never receive database credentials or run SQL. Only audit-trail-service talks to the Audit DB.

2\. **Zero Connector Code Changes if Switching to a Message Queue Later:**

9. **Phase 1 (Now):** Connectors call auditTrailClient.saveAuditTrail(event). Inside @aw-utils/audit-trail-client, it calls POST /api/v1/audit-trail-events.

10. **Phase 2 (Future High Volume):** @aw-utils/audit-trail-client is updated internally to push to a **Message Queue**, and audit-trail-service adds a queue consumer. Connectors only update the npm package version — **their code stays 100% untouched**.

3\. **Overload Protection in Phase 1 (REST):**

11. High-volume connectors (NAS Scanner, Excel Reader) use saveAuditTrailBatch(...) (POST /api/v1/audit-trail-events/batch) to send up to **500 events in 1 HTTP call**.

12. Client-generated eventUuid prevents duplicate rows on retries or queue redeliveries.

[image1]: <data:image/png;base64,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>