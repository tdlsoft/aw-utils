# `audit-trail-service`

Standalone, domain-agnostic REST API service for the Appwizer **Audit Trail System**. It is the sole writer to the append-only, range-partitioned `audit_trail` PostgreSQL table.

---

## Architecture & Standards
- **4-Layer Unidirectional Flow:** `Routes → Controller → Service → Repository → PostgreSQL`
- **Strict TypeScript + Zod:** Fail-fast startup validation for environment variables and strict request DTO validation.
- **Observability:** `x-correlation-id` propagation, logging via `@aw-utils/logger` (`LOG_FORMAT=json` for JSON), and a `/health` probe.
- **Security Controls:**
  - `x-api-key` authentication with the single `AUDIT_API_KEY` from `.env`.
  - Rate limit shared by all callers (`429 RATE_LIMIT_EXCEEDED`).
  - `1 MB` request body limit (`413 PAYLOAD_TOO_LARGE`).
  - Automatic `[REDACTED]` masking for sensitive keys (`password`, `token`, `jwt`, `apiKey`, `secret`, etc.) in `oldValue`/`newValue`.
- **Graceful Shutdown:** Handles `SIGTERM` / `SIGINT`, drains active HTTP requests, and closes the PostgreSQL pool cleanly.

---

## Setup & Running Locally

### 1. Database Setup
- **Local PostgreSQL (`5432` — default):** Ensure `audit_trail_db` exists, then apply the schema with `npm run migrate` from `audit-trail-service/`, with `DATABASE_URL` set to an admin user (`audit_service_role` cannot create tables).
- **Optional Docker PostgreSQL (`5433`):** Run `docker compose up -d` from the parent folder and set port `5433` in `.env`.

### 2. Install Dependencies (including the Logger)
The service uses `@aw-utils/logger`, which is published to GitHub Packages as `@tdlsoft/logger`.

**a. Log in to GitHub Packages (once per machine).** Enter your GitHub username, and a GitHub token with `read:packages` as the password:
```powershell
npm login --scope=@tdlsoft --registry=https://npm.pkg.github.com --auth-type=legacy
```

**b. Check the `.npmrc` file.** It is already in this folder and contains:
```ini
@tdlsoft:registry=https://npm.pkg.github.com
```

**c. Install.** `package.json` already lists the logger, so no separate install command is needed:
```powershell
cd "E:\appwizer\audit trail mvp\audit-trail-service"
npm install
```

In CI there is no saved login. With GitHub Actions, set `registry-url: 'https://npm.pkg.github.com'` on `actions/setup-node`, and pass `NODE_AUTH_TOKEN` to the install step. The token needs access to the package.

### 3. Configure Environment
```powershell
copy .env.example .env
```

### 4. Set the API Key
Generate a key and put it in `.env`:
```powershell
npm run keygen
```
```env
AUDIT_API_KEY=<generated key>
```
Every caller sends this same value as `x-api-key`.

### 5. Run & Build
```powershell
npm run dev      # Watch mode (tsx) on PORT (default 4010)
npm run build    # Compile TypeScript to dist/
npm start        # Run compiled production build
```

---

## REST API Endpoints

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Service is running (`200 OK`) |
| `POST` | `/api/v1/audit-trail-events` | `x-api-key` | Record single event (`201 Created`, or `200 OK` if duplicate `eventUuid`) |
| `POST` | `/api/v1/audit-trail-events/batch` | `x-api-key` | Atomic bulk insert (max **500** events, `201 Created`) |
| `GET` | `/api/v1/audit-trail-events` | `x-api-key` | Paginated search (`tenantId` required, `itemsPerPage` 1–100, `ORDER BY occurred_at DESC, id DESC`) |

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
