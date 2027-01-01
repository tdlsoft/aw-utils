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
- **Fail-Fast Configuration:** Validates `PORT`, `DATABASE_URL`, `LOG_LEVEL`, and `AUDIT_API_KEYS_JSON` at startup; exits immediately if misconfigured.
- **Observability:** Automatic `x-correlation-id` propagation and logging via `@aw-utils/logger`, JSON with `LOG_FORMAT=json` (`src/common/logger.ts`).
- **Immutability & Least Privilege:** `audit_trail` is append-only; the service DB role (`audit_service_role`) has only `INSERT` and `SELECT` privileges (`UPDATE`, `DELETE`, `TRUNCATE` are revoked).
- **Graceful Shutdown:** Handles `SIGTERM` / `SIGINT` by closing the HTTP server and PostgreSQL pool cleanly.

---

## 2. Step-by-Step Project Breakdown

### Part A: Database & Docker Setup (`migrations/`, `docker-compose.yml`)
1. **`docker-compose.yml`**
   - Runs `postgres:16-alpine` (`audit-trail-postgres`) on host port **`5433`** (`audit_trail_db`).
   - Automatically executes SQL scripts in `migrations/` on first container initialization.
2. **`migrations/001_init_audit_trail.sql`**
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
| `src/config/env.ts` | Fail-fast Zod validation for `.env` and `AUDIT_API_KEYS_JSON`. |
| `src/common/logger.ts` | Shared `@aw-utils/logger` factory (`LOG_LEVEL`, `LOG_FORMAT`, `LOG_DIR`). |
| `src/common/middleware/requestContext.ts` | Reads/generates `x-correlation-id` and logs request duration. |
| `src/common/errors/domainError.ts` | Typed `DomainError` (`UNAUTHORIZED`, `FORBIDDEN`, `VALIDATION_ERROR`, `INVALID_QUERY`, `RATE_LIMIT_EXCEEDED`, etc.). |
| `src/common/middleware/errorHandler.ts` | Global Express error handler mapping errors to `{ errorCode, message, details? }`. |
| `src/middleware/auth.ts` | Validates `x-api-key` via SHA-256 hash and enforces `WRITE` / `READ` / `ADMIN` scope. |
| `src/middleware/rateLimit.ts` | Per-API-key sliding window rate limiter (`429 RATE_LIMIT_EXCEEDED`). |
| `src/utils/sanitize.ts` | Redacts sensitive keys (`password`, `token`, `jwt`, `apiKey`, `secret`, etc.) in `oldValue`/`newValue` to `"[REDACTED]"`. |
| `src/schemas/auditEvent.ts` | Zod schemas for single events, `UPPER_SNAKE_CASE` action format, and query parameters. |
| `src/repositories/auditEvent.repository.ts` | Pure parameterized SQL (`insertSingle`, `insertBatch`, `query`, `ping`). |
| `src/services/auditEvent.service.ts` | Business rules: `allowedServices` / `allowedTenantIds` scope checks, max batch size (`500`), redaction. |
| `src/controllers/auditEvent.controller.ts` | Thin HTTP handlers for `POST /`, `POST /batch`, and `GET /`. |
| `src/controllers/health.controller.ts` | Handlers for `GET /health/live` and `GET /health/ready` (`SELECT 1`). |
| `src/app.ts` & `src/index.ts` | `createApp()` factory, `1mb` JSON limit, and graceful shutdown (`SIGTERM`/`SIGINT`). |
| `test/unit/auditEvent.service.test.ts` | Unit tests (mocked repository) for redaction, scope checks, and batch limits. |
| `test/integration/auditTrail.e2e.test.ts` | Supertest E2E tests against live PostgreSQL (health, auth, idempotency, query). |

#### REST API Endpoints
- `GET /health` & `GET /health/ready` — DB connectivity check (`200 OK` / `503 Service Unavailable`)
- `GET /health/live` — Liveness probe (`200 OK`)
- `POST /api/v1/audit-trail-events` — Single event (`WRITE` key; `201 Created` or `200 OK` if duplicate)
- `POST /api/v1/audit-trail-events/batch` — Atomic bulk insert up to **500** events (`WRITE` key; `201 Created`)
- `GET /api/v1/audit-trail-events` — Paginated query (`READ` key; `tenantId` required, `itemsPerPage` 1–100, sorted `occurred_at DESC, id DESC`)

---

### Part C: `@aw-utils/audit-trail-client` (`audit-trail-client/`)
A zero-dependency TypeScript/Node.js client package exposing:
- `createAuditTrailClient(config)` — Initializes with `baseUrl`, `apiKey`, `serviceName`, `timeoutMs` (default `3000ms`), optional `logger`, and optional `getCorrelationId`.
- `saveAuditTrail(event)` — Auto-generates `eventUuid` + UTC `occurredAt`. **Non-blocking:** if the service is unreachable or times out, logs the error and returns `{ accepted: false, eventUuid, errorCode: "AUDIT_SERVICE_UNREACHABLE" }` without throwing.
- `saveAuditTrailBatch(events)` — Sends bulk events to `/api/v1/audit-trail-events/batch` with non-blocking fallback.
- `queryAuditTrail(filters)` — Queries paginated history using a `READ`-scoped key.

---

## 3. How to Run & Test Locally

1. **Start PostgreSQL (Docker):**
   ```powershell
   cd "E:\appwizer\audit trail mvp"
   docker compose up -d
   ```
2. **Start `audit-trail-service`:**
   ```powershell
   cd "E:\appwizer\audit trail mvp\audit-trail-service"
   npm run dev
   ```
3. **Run Automated Tests (Unit + PostgreSQL Integration):**
   ```powershell
   cd "E:\appwizer\audit trail mvp\audit-trail-service"
   npm test
   ```
   *(Verified: 2 test suites, 8/8 tests passing.)*

4. **Default Dev API Keys (in `.env` — replace for production):**
   - **Write Key:** `aw_write_dev_core_api_key` (allowed services: `core-api`, `nas-scanner`, `excel-reader`; tenant: `1`)
   - **Read Key:** `aw_read_dev_admin_key` (scope: `READ`)

---

## 4. How to Use This in Another Project

You do **not** copy `audit-trail-service` into other projects. `audit-trail-service` runs once as a central service, and each host project installs `@aw-utils/audit-trail-client`.

### Step 1: Install the Client Package in the Target Project
- **Local / Monorepo / Dev:**
  ```powershell
  npm install "E:\appwizer\audit trail mvp\audit-trail-client"
  ```
- **Production / Team:** Publish `audit-trail-client` to your private npm registry (or GitHub Packages) and run `npm install @aw-utils/audit-trail-client`.

### Step 2: Generate a Scoped API Key for the New Project
In `E:\appwizer\audit trail mvp\audit-trail-service`:
```powershell
npm run keygen aw_write_<project_name>_01
```
Copy the printed **SHA-256 hash** and add a new entry to `AUDIT_API_KEYS_JSON` in `audit-trail-service/.env`, then restart `audit-trail-service`:
```json
{
  "name": "<project_name>",
  "keyHash": "<sha256-hash>",
  "scope": "WRITE",
  "allowedServices": ["<project_name>"],
  "allowedTenantIds": [1]
}
```

### Step 3: Initialize & Call in the Target Project
Add to the target project's `.env`:
```env
AUDIT_SERVICE_URL=http://localhost:4010
AUDIT_API_KEY=aw_write_<project_name>_01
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

1. **`serviceName` & `allowedServices`:** Must match between `createAuditTrailClient({ serviceName })` and the key's `allowedServices` array in `audit-trail-service/.env`.
2. **`allowedTenantIds`:** List all tenant IDs the project is permitted to write for (or omit `allowedTenantIds` for multi-tenant admin/platform services).
3. **`AUDIT_SERVICE_URL`:** Point to `http://localhost:4010` locally, or the internal/HTTPS URL (e.g. `https://audit.internal.yourdomain.com`) in staging/production.
4. **Domain Conventions:**
   - `action`: Always `UPPER_SNAKE_CASE` in `VERB_NOUN` form (e.g. `TICKET_CREATED`, `FILE_UPLOADED`, `USER_ROLE_UPDATED`).
   - `resourceType`: Singular noun (e.g. `TICKET`, `DOCUMENT`, `INVOICE`, `CLIENT`).
   - `sourceType`: Choose `'UI' | 'API' | 'CONNECTOR' | 'SYSTEM'`.
   - `oldValue` / `newValue`: Send **diff-only** changed fields, never full database rows or raw secrets.
5. **High-Volume Connectors:** Use `saveAuditTrailBatch([...])` (up to 500 events per call) instead of calling `saveAuditTrail()` inside a loop.
6. **Non-Node.js Projects (Python / .NET / Java):** Call `POST /api/v1/audit-trail-events` directly with `x-api-key` and `Content-Type: application/json`, generating `eventUuid` (UUID v4) and `occurredAt` (ISO-8601 UTC) on the caller side.
7. **Production Readiness (Before Going Live):**
   - Replace all dev API keys with `npm run keygen` production keys.
   - Set up a privileged scheduled job (`pg_partman` or monthly cron) to create future monthly partitions beyond `2027-06` and archive/purge data after the 7–8 year compliance retention window.
