# Audit Trail MVP (Appwizer Solutions)

Standalone, domain-agnostic Audit Trail System based on `Audit_Trail_Service_Design.docx` (v1.0).

## Structure

- `docker-compose.yml` — Optional PostgreSQL 16 Docker setup (port `5433`) if you don't use a local PostgreSQL instance.
- `audit-trail-service/` — Standalone Express + TypeScript REST API (`POST /api/v1/audit-trail-events`, `POST /api/v1/audit-trail-events/batch`, `GET /api/v1/audit-trail-events`, `GET /health`).
- `audit-trail-client/` — `@aw-utils/audit-trail-client` npm package (`createAuditTrailClient`, `saveAuditTrail`, `saveAuditTrailBatch`, `queryAuditTrail`) with non-blocking failure fallback.
- `simulation/` — Standalone `AuditTrailSimulator` demo runner (`npm run simulate` from `audit-trail-service/`) covering 8 live scenarios.

## Quick Start

To use the client in another project, see [Integrating into Another Project](audit-trail-client/README.md#integrating-into-another-project-step-by-step).

1. **Set Up Access to the Logger (once per machine):**
   `audit-trail-service` and `audit-trail-client` use `@aw-utils/logger`, which is published to GitHub Packages as `@tdlsoft/logger`.

   **a. Log in to GitHub Packages.** Enter your GitHub username, and a GitHub token with `read:packages` as the password:
   ```bash
   npm login --scope=@tdlsoft --registry=https://npm.pkg.github.com --auth-type=legacy
   ```

   **b. Check the `.npmrc` files.** Both folders already have one, containing:
   ```ini
   @tdlsoft:registry=https://npm.pkg.github.com
   ```

   **c. Install.** Both `package.json` files already list the logger, so the `npm install` in steps 3 and 4 downloads it.

2. **PostgreSQL Setup (Local PostgreSQL `5432` — Recommended):**
   - Create database `audit_trail_db` on your local PostgreSQL (`localhost:5432`), then apply the schema with `npm run migrate` from `audit-trail-service/`, with `DATABASE_URL` set to an admin user (`audit_service_role` cannot create tables).
   - *(Optional, if using Docker instead of local Postgres: `docker compose up -d` and set port `5433` in `audit-trail-service/.env`.)*

3. **Start `audit-trail-service`:**
   ```bash
   cd audit-trail-service
   copy .env.example .env
   npm install
   npm run dev
   ```

4. **Build `@aw-utils/audit-trail-client`:**
   ```bash
   cd audit-trail-client
   npm install
   npm run build
   ```

5. **Run Automated Tests & Live Simulation (from `audit-trail-service/`):**
   - **Unit + Integration Tests (Jest + Supertest):**
     ```bash
     npm test
     ```
   - **Live Simulation Demo (with `npm run dev` running in another terminal):**
     ```bash
     npm run simulate
     ```
     Runs 8 end-to-end scenarios (`AuditTrailSimulator`) including health check, single/duplicate idempotency, batch upload, query + `[REDACTED]` masking, `401`/`403` security checks, and offline fallback.
