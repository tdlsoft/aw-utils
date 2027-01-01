# `audit-trail-service`

Standalone, domain-agnostic REST API service for the Appwizer **Audit Trail System**. It is the sole writer to the append-only, range-partitioned `audit_trail` PostgreSQL table.

---

## Architecture & Standards
- **4-Layer Unidirectional Flow:** `Routes → Controller → Service → Repository → PostgreSQL`
- **Strict TypeScript + Zod:** Fail-fast startup validation for environment variables and strict request DTO validation.
- **Observability:** `x-correlation-id` propagation, logging via `@aw-utils/logger` (`LOG_FORMAT=json` for JSON), and `/health/live` + `/health/ready` probes.
- **Security Controls:**
  - SHA-256 `x-api-key` authentication with `WRITE` / `READ` / `ADMIN` scopes.
  - Per-key `allowedServices` and `allowedTenantIds` enforcement.
  - Per-key sliding-window rate limiting (`429 RATE_LIMIT_EXCEEDED`).
  - `1 MB` request body limit (`413 PAYLOAD_TOO_LARGE`).
  - Automatic `[REDACTED]` masking for sensitive keys (`password`, `token`, `jwt`, `apiKey`, `secret`, etc.) in `oldValue`/`newValue`.
- **Graceful Shutdown:** Handles `SIGTERM` / `SIGINT`, drains active HTTP requests, and closes the PostgreSQL pool cleanly.

---

## Setup & Running Locally

### 1. Database Setup
- **Local PostgreSQL (`5432` — default):** Ensure `audit_trail_db` exists and `../migrations/001_init_audit_trail.sql` has been applied.
- **Optional Docker PostgreSQL (`5433`):** Run `docker compose up -d` from the parent folder and set port `5433` in `.env`.

### 2. Configure Environment
```powershell
cd "E:\appwizer\audit trail mvp\audit-trail-service"
copy .env.example .env
npm install
```

### 3. Generate Scoped API Keys
```powershell
npm run keygen aw_write_my_service_01
```
Add the printed SHA-256 hash to `AUDIT_API_KEYS_JSON` in `.env`:
```json
[
  {
    "name": "my-service",
    "keyHash": "<sha256-hex>",
    "scope": "WRITE",
    "allowedServices": ["my-service"],
    "allowedTenantIds": [1]
  }
]
```

### 4. Run & Build
```powershell
npm run dev      # Watch mode (tsx) on PORT (default 4010)
npm run build    # Compile TypeScript to dist/
npm start        # Run compiled production build
```

---

## REST API Endpoints

| Method | Path | Scope | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | DB connectivity check (`200 OK` / `503 Service Unavailable`) |
| `GET` | `/health/live` | Public | Process liveness probe (`200 OK`) |
| `GET` | `/health/ready` | Public | Database readiness probe (`200 OK` / `503 Service Unavailable`) |
| `POST` | `/api/v1/audit-trail-events` | `WRITE` | Record single event (`201 Created`, or `200 OK` if duplicate `eventUuid`) |
| `POST` | `/api/v1/audit-trail-events/batch` | `WRITE` | Atomic bulk insert (max **500** events, `201 Created`) |
| `GET` | `/api/v1/audit-trail-events` | `READ` | Paginated search (`tenantId` required, `itemsPerPage` 1–100, `ORDER BY occurred_at DESC, id DESC`) |

### Standard Error Envelope
```json
{
  "errorCode": "VALIDATION_ERROR",
  "message": "events batch cannot exceed 500 items",
  "details": [{ "field": "events", "issue": "Array length 620 exceeds max 500" }]
}
```

---

## Testing (Jest + Supertest)

Requires PostgreSQL running (`localhost:5432`, or Docker) for integration tests:
```powershell
npm test              # Run all unit + integration tests
npm run test:unit     # Run unit tests only (mocked repository)
npm run test:integration  # Run Supertest E2E tests against PostgreSQL
```

---

## Live Simulation Demo (`AuditTrailSimulator`)

Run a full end-to-end live simulation (`../simulation/AuditTrailSimulator.ts`) against the running service without needing a separate host project:

1. Ensure PostgreSQL is running, then start `audit-trail-service`:
   ```powershell
   cd "E:\appwizer\audit trail mvp\audit-trail-service"
   npm run dev
   ```
2. In a second terminal, run the simulation:
   ```powershell
   cd "E:\appwizer\audit trail mvp\audit-trail-service"
   npm run simulate
   ```
   This executes 8 scenarios: health check, single event save, duplicate idempotency, batch upload, query + `[REDACTED]` secret masking, `401`/`403` security checks, and non-blocking offline fallback. Customize inputs anytime in `../simulation/runSimulation.ts`.
