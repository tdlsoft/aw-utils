# Audit Trail MVP — Codebase Walkthrough & End-to-End Flow

This document explains the entire **`audit trail mvp`** codebase — **`audit-trail-service`**, **`@aw-utils/audit-trail-client`**, database migrations, lifecycle jobs, and tests — so you can confidently explain any file or code block.

---

## 1. High-Level Architecture

```mermaid
flowchart TD
    A["Host App / Connector (core-api, ticketing, NAS scanner)"] --> B["@aw-utils/audit-trail-client (enrich + timeout + non-blocking fallback)"]
    B -->|"POST / GET + x-api-key"| C["Express App (audit-trail-service/src/app.ts)"]
    C --> D["createExpressLogMiddleware (@aw-utils/logger + x-correlation-id)"]
    D --> E["express.json({ limit: '1mb' })"]
    E --> F["requireApiKey (SHA-256 + 60s cache + DB/env fallback)"]
    F --> G["requireScope('write' | 'read') (403 if missing)"]
    G --> H["perKeyRateLimit (in-memory bucket / keyHash, 429)"]
    H --> I["validateRequest (Zod schema, 400)"]
    I --> J["AuditEventController (assertKeyCanAccess: tenantId + serviceName)"]
    J --> K["AuditEventService (batch cap + redactSensitiveFields)"]
    K --> L["AuditEventRepository (raw SQL + ON CONFLICT DO NOTHING)"]
    L --> M["PostgreSQL: audit_trail (monthly range-partitioned, append-only)"]
    C -.->|"Errors"| N["globalErrorHandler (DomainError / 413 / 400 / 500)"]
```

**Core design principles:**
- **Zero DB coupling for callers:** Only `audit-trail-service` connects to `audit_trail_db`.
- **Append-only immutability:** `audit_service_role` only has `INSERT` and `SELECT` on `audit_trail` (`UPDATE`, `DELETE`, `TRUNCATE` are revoked).
- **Idempotency:** `UNIQUE (event_uuid, occurred_at)` + `ON CONFLICT DO NOTHING` prevents duplicate rows on retries or future queue redeliveries.
- **Best-effort client:** Write failures/timeouts never crash or block the caller's business flow.

---

## 2. Repository Layout

```text
audit trail mvp/
├── docker-compose.yml                        # Local Postgres 16 container (port 5433 -> 5432)
├── migrations/
│   ├── 001_init_audit_trail.sql              # Partitioned audit_trail table, indexes, audit_service_role
│   ├── 002_create_audit_api_keys.sql         # audit_api_keys table (no hardcoded dev keys)
│   └── 003_add_api_key_scopes.sql            # scopes, allowed_service_names, allowed_tenant_ids
├── simulation/
│   ├── AuditTrailSimulator.ts                # End-to-end simulator using @aw-utils/audit-trail-client
│   └── runSimulation.ts                      # Entry point (`npm run simulate`)
├── audit-trail-client/                       # Reusable npm package (@aw-utils/audit-trail-client)
│   └── src/
│       ├── index.ts                          # Public exports
│       ├── types.ts                          # Strict TypeScript interfaces
│       └── client.ts                         # createAuditTrailClient() (save, batch, query)
└── audit-trail-service/                      # Standalone Express + PostgreSQL REST API
    ├── src/
    │   ├── index.ts                          # Server boot + SIGTERM/SIGINT graceful shutdown
    │   ├── app.ts                            # Express app wiring + middleware order
    │   ├── config/env.ts                     # Zod-validated env config + AUDIT_API_KEYS_JSON
    │   ├── common/
    │   │   ├── logger.ts                     # @aw-utils/logger instance
    │   │   ├── errors/domainError.ts         # Typed HTTP error class
    │   │   └── middleware/
    │   │       ├── auth.ts                   # requireApiKey, requireScope, assertKeyCanAccess
    │   │       ├── rateLimit.ts              # perKeyRateLimit (429)
    │   │       ├── validate.ts               # Zod request validation (400)
    │   │       └── errorHandler.ts           # globalErrorHandler (DomainError / 413 / 400 / 500)
    │   ├── database/
    │   │   ├── sequelize.ts                  # Shared Sequelize instance
    │   │   ├── migrator.ts                   # Umzug + PostgreSQL advisory lock
    │   │   ├── runMigrations.ts              # CLI migration runner
    │   │   └── seedDevKeys.ts                # Dev-only key seeder (refuses production)
    │   ├── migrations/                       # Forward-only Umzug TS wrappers (001, 002, 003)
    │   ├── models/                           # Sequelize models (audit_trail, audit_api_keys)
    │   ├── schemas/auditEvent.ts             # Zod schemas (single, batch, query)
    │   ├── utils/sanitize.ts                 # Secret & PII masking (oldValue, newValue, metadata)
    │   ├── repositories/
    │   │   ├── auditEvent.repository.ts      # Parameterized SQL insert, batch tx, filtered query
    │   │   └── apiKey.repository.ts          # Active API key lookup by SHA-256 hash
    │   ├── services/auditEvent.service.ts    # Batch size check, sanitization, repo delegation
    │   ├── controllers/
    │   │   ├── auditEvent.controller.ts      # HTTP handlers + scope/tenant/service checks
    │   │   └── health.controller.ts          # live & ready handlers
    │   ├── routes/
    │   │   ├── auditEvents.ts                # POST /, POST /batch, GET /
    │   │   └── health.ts                     # GET /health, /health/live, /health/ready
    │   └── jobs/
    │       ├── partitionManager.ts           # Creates upcoming monthly partitions
    │       ├── runPartitionManager.ts        # CLI (`npm run partitions:ensure`)
    │       ├── archiveAuditTrail.ts          # Exports expired partitions to .jsonl.gz + optional drop
    │       └── runArchive.ts                 # CLI (`npm run archive:run`)
    └── test/
        ├── unit/securityAndJobs.test.ts      # Unit tests (6/6)
        └── integration/                      # E2E + rate-limit tests
```

---

## 3. Startup & Shutdown Flow (`src/index.ts`, `src/config/env.ts`, `src/app.ts`)

### 3.1 `src/config/env.ts`
- Validates `NODE_ENV`, `PORT` (default `4010`), `DATABASE_URL`, `LOG_LEVEL`, `MAX_BATCH_SIZE` (default `500`, max `1000`), `DEFAULT_RATE_LIMIT_PER_MIN` (default `120`), and `AUDIT_API_KEYS_JSON` using **Zod**.
- Fails fast (`process.exit(1)`) if any required env var or JSON API key entry is invalid.
- Each fallback API key entry supports `{ name, keyHash, rateLimitPerMin?, scopes?, allowedServiceNames?, allowedTenantIds? }` (`scopes` defaults to `['write']`).

### 3.2 `src/app.ts`
Registers middleware in strict order:
1. `createExpressLogMiddleware({ logger, logHttpRequests: true })` from `@aw-utils/logger` — reads/generates `x-correlation-id`, binds `AsyncLocalStorage`, and logs every finished HTTP request with duration and status.
2. `express.json({ limit: '1mb' })` — enforces 1 MB body cap (`413 PAYLOAD_TOO_LARGE` if exceeded).
3. Health router (`/health`, `/health/live`, `/health/ready`).
4. Audit events router (`/api/v1/audit-trail-events`).
5. `globalErrorHandler` — registered **last** so it catches errors from every route and middleware.

### 3.3 `src/index.ts`
- Starts HTTP server on `env.port`.
- Registers `SIGTERM` and `SIGINT` handlers calling `shutdown(signal)`:
  - Guards against double execution (`isShuttingDown`).
  - Stops accepting new connections (`server.close()`), then closes the Sequelize PostgreSQL pool cleanly (`sequelize.close()`).
  - Arms a `.unref()` **10-second safety timer** that forces exit if in-flight requests hang.

---

## 4. Security & Middleware Pipeline (`src/common/middleware/`)

### 4.1 `auth.ts` — Authentication + Scoping + Tenant/Service Isolation
1. **`requireApiKey`**:
   - Reads `x-api-key` header (missing → `401 UNAUTHORIZED`).
   - Hashes raw key with **SHA-256** (raw keys are never stored in DB or memory).
   - Checks a **60-second in-memory cache** (`keyCache`) keyed by hash to avoid a DB query on every request.
   - On cache miss: queries `audit_api_keys` (`apiKeyRepo.findActiveByHash(hash)`), falling back to `env.apiKeys` (`AUDIT_API_KEYS_JSON`) if DB lookup fails or key isn't in DB.
   - Attaches `req.apiContext` (`name`, `keyHash`, `scopes`, `rateLimitPerMin`, `allowedServiceNames`, `allowedTenantIds`).
2. **`requireScope('read' | 'write')`**:
   - Enforces write-only keys on `POST` routes and read-only keys on `GET` routes. Missing scope → `403 FORBIDDEN`.
3. **`assertKeyCanAccess(apiContext, { tenantId, serviceName? })`**:
   - If `allowedTenantIds` is set on the key, rejects any request targeting another `tenantId` (`403 FORBIDDEN`).
   - If `allowedServiceNames` is set on the key, rejects any request claiming another `serviceName` (`403 FORBIDDEN`).

### 4.2 `rateLimit.ts` — Per-Key Rate Limiting
- Maintains an in-memory fixed 60-second window bucket per `keyHash`.
- Uses `apiContext.rateLimitPerMin` if overridden on the key, otherwise `env.defaultRateLimitPerMin` (`120`).
- Exceeding the limit returns `429 RATE_LIMIT_EXCEEDED`.

### 4.3 `validate.ts` — Zod Request Validation
- Runs `schema.safeParse(req[source])`.
- On failure, forwards a `DomainError(400, ...)` with field-level `details[]` (`INVALID_QUERY` for query params with explicit `"tenantId is required"` message, `VALIDATION_ERROR` for request body).
- On success: stores parsed query on `req.validatedQuery` (since `req.query` is read-only/typed separately in Express 5 types) or replaces `req.body`.

### 4.4 `errorHandler.ts` — Unified Error Responses
- `DomainError` → uses its `statusCode`, `errorCode`, `message`, and optional `details`.
- Express body-parser `entity.too.large` → `413 PAYLOAD_TOO_LARGE`.
- Express body-parser `entity.parse.failed` → `400 VALIDATION_ERROR`.
- Unexpected errors → logs stack trace via `@aw-utils/logger` with `correlationId`, returns safe `500 INTERNAL_ERROR`.

---

## 5. Business Flow: Routes → Controllers → Service → Repository

### 5.1 Routes (`src/routes/auditEvents.ts` & `health.ts`)
| Method & Path | Middleware Chain | Handler |
| :--- | :--- | :--- |
| `GET /health/live` | — | `HealthController.live` |
| `GET /health`, `GET /health/ready` | — | `HealthController.ready` (DB ping via `sequelize.authenticate()`) |
| `POST /api/v1/audit-trail-events` | `requireApiKey` → `requireScope('write')` → `perKeyRateLimit` → `validateRequest(auditEventSchema, 'body')` | `recordSingle` |
| `POST /api/v1/audit-trail-events/batch` | `requireApiKey` → `requireScope('write')` → `perKeyRateLimit` → `validateRequest(batchAuditEventsSchema, 'body')` | `recordBatch` |
| `GET /api/v1/audit-trail-events` | `requireApiKey` → `requireScope('read')` → `perKeyRateLimit` → `validateRequest(queryAuditTrailSchema, 'query')` | `query` |

### 5.2 Validation Schema (`src/schemas/auditEvent.ts`)
- `eventUuid`: valid UUID.
- `tenantId`: positive integer (`z.coerce.number().int().positive()`).
- `sourceType`: enum `UI | API | CONNECTOR | SYSTEM`.
- `action`: must match **`UPPER_SNAKE_CASE`** (`/^[A-Z][A-Z0-9_]*$/`).
- `resourceType`: must match **`UPPER_SNAKE_CASE`**.
- `occurredAt`: ISO-8601 timestamp with offset/UTC.
- `pageNumber` defaults to `1`; `itemsPerPage` defaults to `20` (capped `1–100`).

### 5.3 Controller (`src/controllers/auditEvent.controller.ts`)
- **`recordSingle`**: calls `assertKeyCanAccess(...)` → `service.recordSingle(event)`. Returns **`201`** if newly inserted, **`200`** if `duplicate: true`.
- **`recordBatch`**: loops through **every** event to run `assertKeyCanAccess(...)` **before** calling the service (all-or-nothing authorization) → returns **`201`** with `{ acceptedCount, duplicateCount }`.
- **`query`**: checks `assertKeyCanAccess(...)` against `query.tenantId` and optional `query.serviceName` → returns **`200`**.

### 5.4 Service (`src/services/auditEvent.service.ts`) & Sanitization (`src/utils/sanitize.ts`)
- `toInsertRow(event)` maps input and passes **`oldValue`, `newValue`, AND `metadata`** through `redactSensitiveFields(...)`.
- `sanitize.ts` recursively masks sensitive keys (`password`, `secret`, `token`, `jwt`, `accessToken`, `refreshToken`, `apiKey`, `privateKey`, `clientSecret`, `authorization`, `cookie`, `panNumber`, `pan`, `aadhaar`, `gstin`) as `'[REDACTED]'` and scrubs inline `Bearer <token>` and JWT strings.
- `recordBatch` enforces `1 <= events.length <= maxBatchSize` (default `500`), throwing `400 VALIDATION_ERROR` before opening a DB transaction.

### 5.5 Repository (`src/repositories/auditEvent.repository.ts`)
Uses parameterized SQL (`$1, $2, ...` with `bind`) — intentionally chosen to support PostgreSQL's `ON CONFLICT (event_uuid, occurred_at) DO NOTHING` and partitioned tables efficiently:
- `insertRow(row, tx?)`: runs `INSERT ... ON CONFLICT (event_uuid, occurred_at) DO NOTHING RETURNING id`. If 0 rows returned, `duplicate = true`.
- `insertBatch(rows)`: runs all inserts inside **one ACID transaction**, counting `acceptedCount` vs `duplicateCount`.
- `query(criteria)`: dynamically builds `WHERE tenant_id = $1 AND ...` filters, runs a `COUNT(*)::int` query for `totalCount`, and fetches the requested page ordered newest-first (`ORDER BY occurred_at DESC, id DESC LIMIT ... OFFSET ...`).

---

## 6. Database Schema, Migrations & Least-Privilege Role

### 6.1 Migrations (`migrations/` + `src/migrations/`)
Managed by **Umzug** under a PostgreSQL advisory lock (`MIGRATION_ADVISORY_LOCK_ID = 98234101` in [migrator.ts](file:///d:/OFFICE%20WORK/SKJ/audit%20trail%20mvp/audit-trail-service/src/database/migrator.ts)) so concurrent deploys never race:
1. **`001_init_audit_trail.sql`**:
   - Creates `audit_trail` partitioned by `RANGE (occurred_at)` with `PRIMARY KEY (id, occurred_at)` and `UNIQUE (event_uuid, occurred_at)`.
   - Creates 3 indexes: `(tenant_id, resource_type, resource_id, occurred_at DESC)`, `(tenant_id, actor_id, occurred_at DESC)`, and partial index on `correlation_id WHERE correlation_id IS NOT NULL`.
   - Creates monthly partitions (`2026_12`–`2027_06`) + `audit_trail_default` safety partition.
   - Creates least-privilege role **`audit_service_role`** with **`INSERT, SELECT`** only (`UPDATE, DELETE, TRUNCATE` revoked).
2. **`002_create_audit_api_keys.sql`**:
   - Creates `audit_api_keys` (`id`, `name`, `key_hash` UNIQUE, `is_active`, `rate_limit_per_min`, `created_at`, `revoked_at`) + partial index on active hashes.
   - Grants `SELECT` only to `audit_service_role`.
   - Dev keys are **not** seeded in this migration (moved to `seedDevKeys.ts`).
3. **`003_add_api_key_scopes.sql`**:
   - Adds `scopes text[] NOT NULL DEFAULT ARRAY['write']`, `allowed_service_names text[] NULL`, and `allowed_tenant_ids bigint[] NULL`.

### 6.2 Dev Key Seeder (`src/database/seedDevKeys.ts`)
- Refuses to run when `NODE_ENV=production`.
- Idempotently seeds `core-api-dev` (`['write']`), `admin-ui-dev` (`['read']`), and `diy-gap-backend` (`['write']`).

---

## 7. Lifecycle Jobs (`src/jobs/`)

| Job | Script | What It Does |
| :--- | :--- | :--- |
| **`partitionManager.ts`** | `npm run partitions:ensure` | Creates monthly partitions for the current month + `PARTITION_MONTHS_AHEAD` (default `3`) using `CREATE TABLE IF NOT EXISTS ... PARTITION OF audit_trail`. Safe identifier regex check prevents SQL injection. |
| **`archiveAuditTrail.ts`** | `npm run archive:run` | Queries `pg_inherits` for partitions older than `RETENTION_MONTHS` (default `96` = 8 years). Exports each to `<ARCHIVE_DIR>/<partition>.jsonl.gz`. Only runs `DROP TABLE` when `ARCHIVE_DRY_RUN=false` (uses `ARCHIVE_DATABASE_URL` because `audit_service_role` cannot drop tables). |

---

## 8. Client Package (`@aw-utils/audit-trail-client`)

[client.ts](file:///d:/OFFICE%20WORK/SKJ/audit%20trail%20mvp/audit-trail-client/src/client.ts) exposes `createAuditTrailClient(config)` with 3 methods:
- **`enrichEvent(event)`**: auto-generates `eventUuid` (`crypto.randomUUID()`) and `occurredAt` (UTC ISO string), attaches `serviceName`, and resolves `correlationId` in priority order:
  1. `event.correlationId`
  2. `config.getCorrelationId?.()`
  3. Soft dynamic `require('@aw-utils/logger')?.getLogContext?.()?.correlationId` (zero hard dependency)
- **`requestWithTimeout()`**: wraps native `fetch` with `AbortController` (`timeoutMs`, default `3000ms`) and injects `x-api-key`.
- **`saveAuditTrail(event)`**: **never throws** on HTTP errors or network timeouts — logs via `config.logger` and returns `{ accepted: false, eventUuid, errorCode: 'AUDIT_SERVICE_UNREACHABLE' | ... }`.
- **`saveAuditTrailBatch(events)`**: sends `{ events }` to `/batch`; non-blocking fallback returns `{ acceptedCount: 0, duplicateCount: 0, accepted: false, errorCode }`.
- **`queryAuditTrail(filters)`**: calls `GET /api/v1/audit-trail-events?...` (throws on non-2xx since dashboard reads expect real error feedback).

---

## 9. Quick Command Reference

```powershell
cd "d:\OFFICE WORK\SKJ\audit trail mvp\audit-trail-service"

npm install                # Links local @aw-utils/logger
npm run build              # Compiles TypeScript -> dist/
npm run migrate            # Runs Umzug migrations under advisory lock
npm run seed:dev-keys      # Seeds dev API keys (non-production only)
npm run partitions:ensure  # Ensures upcoming monthly partitions exist
npm run archive:run        # Runs retention archival (dry-run by default)
npm test                   # Runs Jest unit & integration tests
npm run dev                # Starts service on port 4010
npm run simulate           # Runs end-to-end simulation script
```

---

## 10. Code Review Q&A Cheat Sheet

| Question | Answer |
| :--- | :--- |
| **Why is `UNIQUE (event_uuid, occurred_at)` composite?** | PostgreSQL requires the partition key (`occurred_at`) to be part of every `PRIMARY KEY` and `UNIQUE` constraint on a partitioned table. |
| **Why does `auditEvent.repository.ts` use raw SQL instead of Sequelize models?** | To cleanly use PostgreSQL `ON CONFLICT (event_uuid, occurred_at) DO NOTHING RETURNING id` for atomic idempotency checks on a partitioned table. |
| **Why is `migrator.ts` using `pg_advisory_lock`?** | So if multiple containers start simultaneously during deployment, only one runs migrations while the others wait. |
| **Why does `archiveAuditTrail.ts` need `ARCHIVE_DATABASE_URL`?** | Because the runtime `audit_service_role` intentionally has `UPDATE`, `DELETE`, and `TRUNCATE` revoked — only an admin role should drop expired partitions. |
| **Why doesn't `saveAuditTrail()` throw when the audit service is down?** | Auditing is non-blocking best-effort: an unreachable audit service must never stop a user's core business transaction. |
| **Why does `client.ts` use a `try/catch require('@aw-utils/logger')`?** | It automatically picks up `correlationId` when `@aw-utils/logger` is installed, without forcing a hard dependency on callers that don't use it. |
