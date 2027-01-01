# Audit Trail MVP — Project Overview, Architecture & Integration Guide

**Prepared for:** Appwizer Solutions  
**Location:** `E:\appwizer\audit trail mvp`  
**Stack:** Node.js (v24 LTS) + TypeScript (Strict) + Express + PostgreSQL 16 + Jest / Supertest  

---

## 1. Project Overview

The **Audit Trail System** is a standalone, domain-agnostic compliance and activity-logging platform designed to record immutable audit events from multiple host applications and connectors (Core API, Ticketing, NAS Scanner, Excel Reader, Smart Tracker, etc.) in a single centralized PostgreSQL database.

The system follows the **REST Today → Message Queue Later** architecture and is split into three clean components:

```text
[ Host Apps / Connectors ]  (Core API, Smart Tracker, NAS Scanner, Excel Reader)
           │  calls saveAuditTrail() / saveAuditTrailBatch()
           ▼
[ @aw-utils/audit-trail-client ]  (audit-trail-client/)
           │  HTTP REST + x-api-key + x-correlation-id (non-blocking fallback)
           ▼
[ audit-trail-service ]           (audit-trail-service/)
           │  Routes -> Controller -> Service -> Repository
           ▼
[ PostgreSQL 16 ]                 (audit_trail_db, partitioned append-only table)
```

### Key Engineering & Coding Standards Applied
- **4-Layer Unidirectional Flow:** `Routes → Controller → Service → Repository → DB` (controllers contain zero SQL or business logic; repositories contain only parameterized SQL).
- **Strict TypeScript:** `"strict": true` with typed DTOs and Zod validation at boundaries.
- **Fail-Fast Configuration:** Validates `PORT`, `DATABASE_URL`, `LOG_LEVEL`, and `AUDIT_API_KEY` at startup; exits immediately if misconfigured.
- **Observability:** Automatic `x-correlation-id` propagation and logging via `@aw-utils/logger`, JSON with `LOG_FORMAT=json` (`src/common/logger.ts`).
- **Immutability & Least Privilege:** `audit_trail` is append-only; the service DB role (`audit_service_role`) has only `INSERT` and `SELECT` privileges (`UPDATE`, `DELETE`, `TRUNCATE` are revoked).
- **Graceful Shutdown:** Handles `SIGTERM` / `SIGINT` by closing the HTTP server and PostgreSQL pool cleanly.

---

## 2. Step-by-Step Project Breakdown

### Part A: Database & Docker Setup (`docker-compose.yml`, `src/migrations/`)
1. **`docker-compose.yml`**
   - Runs `postgres:16-alpine` (`audit-trail-postgres`) on host port **`5433`** (`audit_trail_db`).
   - Starts an empty database: apply the schema with `npm run migrate` from `audit-trail-service/`, with `DATABASE_URL` set to an admin user (`audit_service_role` cannot create tables).
2. **`audit-trail-service/src/migrations/001_init_audit_trail.ts`**
   - Creates the range-partitioned `audit_trail` table (`PARTITION BY RANGE (occurred_at)`):
     - Primary key: `(id, occurred_at)`
     - Idempotency key: `UNIQUE (event_uuid, occurred_at)`
     - `source_type` check constraint: `'UI' | 'API' | 'CONNECTOR' | 'SYSTEM'`
   - Creates 3 performance indexes:
     - `idx_audit_tenant_resource` on `(tenant_id, resource_type, resource_id, occurred_at DESC)`
     - `idx_audit_tenant_actor` on `(tenant_id, actor_id, occurred_at DESC)`
     - `idx_audit_correlation` on `(correlation_id) WHERE correlation_id IS NOT NULL`
   - Creates monthly partitions (`2026-12` through `2027-06`) plus `audit_trail_default` safety partition so inserts never fail at month/year boundaries.
   - Creates `audit_service_role` with `INSERT, SELECT` only (`UPDATE, DELETE, TRUNCATE` revoked).

---

### Part B: `audit-trail-service` (`audit-trail-service/`)
| Layer / File | Purpose |
| :--- | :--- |
| `src/config/env.ts` | Fail-fast Zod validation for `.env`. |
| `src/common/logger.ts` | Shared `@aw-utils/logger` factory (`LOG_LEVEL`, `LOG_FORMAT`, `LOG_DIR`). |
| `src/common/middleware/requestContext.ts` | Reads/generates `x-correlation-id` and logs request duration. |
| `src/common/errors/apiError.ts` | Typed `ApiError` (`UNAUTHORIZED`, `FORBIDDEN`, `VALIDATION_ERROR`, `INVALID_QUERY`, `RATE_LIMIT_EXCEEDED`, etc.). |
| `src/common/middleware/errorHandler.ts` | Global Express error handler mapping errors to `{ errorCode, message, details? }`. |
| `src/middleware/auth.ts` | Checks `x-api-key` against `AUDIT_API_KEY`. |
| `src/middleware/rateLimiter.ts` | Rate limit shared by all callers (`429 RATE_LIMIT_EXCEEDED`). |
| `src/utils/sanitize.ts` | Redacts sensitive keys (`password`, `token`, `jwt`, `apiKey`, `secret`, etc.) in `oldValue`/`newValue` to `"[REDACTED]"`. |
| `src/schemas/auditEvent.ts` | Zod schemas for single events, `UPPER_SNAKE_CASE` action format, and query parameters. |
| `src/repositories/auditEvent.repository.ts` | Pure parameterized SQL (`insertSingle`, `insertBatch`, `query`, `ping`). |
| `src/services/auditEvent.service.ts` | Business rules: max batch size (`500`), redaction. |
| `src/controllers/auditEvent.controller.ts` | Thin HTTP handlers for `POST /`, `POST /batch`, and `GET /`. |
| `src/routes/health.ts` | `GET /health`, returns `200 OK`. |
| `src/app.ts` & `src/index.ts` | `createApp()` factory, `1mb` JSON limit, and graceful shutdown (`SIGTERM`/`SIGINT`). |
| `test/unit/auditEvent.service.test.ts` | Unit tests (mocked repository) for redaction and batch limits. |
| `test/integration/auditTrail.e2e.test.ts` | Supertest E2E tests against live PostgreSQL (health, auth, idempotency, query). |

#### REST API Endpoints
- `GET /health` — Service is running (`200 OK`)
- `POST /api/v1/audit-trail-events` — Single event (`201 Created` or `200 OK` if duplicate)
- `POST /api/v1/audit-trail-events/batch` — Atomic bulk insert up to **500** events (`201 Created`)
- `GET /api/v1/audit-trail-events` — Paginated query (`tenantId` required, `itemsPerPage` 1–100, sorted `occurred_at DESC, id DESC`)

---

### Part C: `@aw-utils/audit-trail-client` (`audit-trail-client/`)
A zero-dependency TypeScript/Node.js client package exposing:
- `createAuditTrailClient(config)` — Initializes with `baseUrl`, `apiKey`, `serviceName`, `timeoutMs` (default `3000ms`), optional `logger`, and optional `getCorrelationId`.
- `saveAuditTrail(event)` — Auto-generates `eventUuid` + UTC `occurredAt`. **Non-blocking:** if the service is unreachable or times out, logs the error and returns `{ accepted: false, eventUuid, errorCode: "AUDIT_SERVICE_UNREACHABLE" }` without throwing.
- `saveAuditTrailBatch(events)` — Sends bulk events to `/api/v1/audit-trail-events/batch` with non-blocking fallback.
- `queryAuditTrail(filters)` — Queries paginated history using the API key.

---

## 3. How to Run & Test Locally

1. **Start PostgreSQL (Docker):**
   ```powershell
   cd "E:\appwizer\audit trail mvp"
   docker compose up -d
   ```
2. **Create the schema (first time only):**
   ```powershell
   cd "E:\appwizer\audit trail mvp\audit-trail-service"
   $env:DATABASE_URL="postgres://audit_admin:audit_admin_password@localhost:5433/audit_trail_db"
   npm run migrate
   Remove-Item Env:DATABASE_URL
   ```
3. **Start `audit-trail-service`:**
   ```powershell
   cd "E:\appwizer\audit trail mvp\audit-trail-service"
   npm run dev
   ```
4. **Run Automated Tests (Unit + PostgreSQL Integration):**
   ```powershell
   cd "E:\appwizer\audit trail mvp\audit-trail-service"
   npm test
   ```
   *(Verified: 2 test suites, 8/8 tests passing.)*

5. **API Key:** set `AUDIT_API_KEY` in `.env` (generate one with `npm run keygen`).

---

## 4. How to Use This in Another Project

You do **not** copy `audit-trail-service` into other projects. `audit-trail-service` runs once as a central service, and each host project installs `@aw-utils/audit-trail-client`.

### Step 1: Install the Client Package in the Target Project
- **Local / Monorepo / Dev:**
  ```powershell
  npm install "E:\appwizer\audit trail mvp\audit-trail-client"
  ```
- **Production / Team:** Publish `audit-trail-client` to your private npm registry (or GitHub Packages) and run `npm install @aw-utils/audit-trail-client`.

### Step 2: Get the API Key
Use the `AUDIT_API_KEY` value from `audit-trail-service/.env`. All projects share this one key.

### Step 3: Initialize & Call in the Target Project
Add to the target project's `.env`:
```env
AUDIT_SERVICE_URL=http://localhost:4010
AUDIT_API_KEY=<same value as the service>
```
Initialize once at startup (e.g. `src/audit/auditClient.ts`):
```ts
import { createAuditTrailClient } from '@aw-utils/audit-trail-client';

export const auditTrailClient = createAuditTrailClient({
  baseUrl: process.env.AUDIT_SERVICE_URL!,
  apiKey: process.env.AUDIT_API_KEY!,
  serviceName: '<project_name>',
  timeoutMs: 3000,
  // Optional: the current request's ID, from wherever your application keeps it
  // getCorrelationId: () => requestStore.getStore()?.requestId,
});
```
Record events wherever business mutations occur:
```ts
await auditTrailClient.saveAuditTrail({
  tenantId: 1,
  sourceType: 'API',
  resourceType: 'INVOICE',
  resourceId: 'INV-101',
  actorId: '45',
  actorRole: 'ADMIN',
  action: 'INVOICE_APPROVED',
  oldValue: { status: 'PENDING' },
  newValue: { status: 'APPROVED' },
  metadata: { ipAddress: req.ip },
});
```

---

## 5. What Must Change Per Project (Checklist)

When integrating into a new project, review and customize these items:

1. **`serviceName`:** Set it in `createAuditTrailClient({ serviceName })` to identify your application.
2. **Tenant IDs:** Send the correct `tenantId` on every event. The service does not restrict which tenants a key can use.
3. **`AUDIT_SERVICE_URL`:** Point to `http://localhost:4010` locally, or the internal/HTTPS URL (e.g. `https://audit.internal.yourdomain.com`) in staging/production.
4. **Domain Conventions:**
   - `action`: Always `UPPER_SNAKE_CASE` in `VERB_NOUN` form (e.g. `TICKET_CREATED`, `FILE_UPLOADED`, `USER_ROLE_UPDATED`).
   - `resourceType`: Singular noun (e.g. `TICKET`, `DOCUMENT`, `INVOICE`, `CLIENT`).
   - `sourceType`: Choose `'UI' | 'API' | 'CONNECTOR' | 'SYSTEM'`.
   - `oldValue` / `newValue`: Send **diff-only** changed fields, never full database rows or raw secrets.
5. **High-Volume Connectors:** Use `saveAuditTrailBatch([...])` (up to 500 events per call) instead of calling `saveAuditTrail()` inside a loop.
6. **Non-Node.js Projects (Python / .NET / Java):** Call `POST /api/v1/audit-trail-events` directly with `x-api-key` and `Content-Type: application/json`, generating `eventUuid` (UUID v4) and `occurredAt` (ISO-8601 UTC) on the caller side.
7. **Production Readiness (Before Going Live):**
   - Use a separate `AUDIT_API_KEY` for production, generated with `npm run keygen`.
   - Set up a privileged scheduled job (`pg_partman` or monthly cron) to create future monthly partitions beyond `2027-06` and archive/purge data after the 7–8 year compliance retention window.
