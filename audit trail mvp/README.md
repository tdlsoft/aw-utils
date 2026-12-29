# Audit Trail MVP (Appwizer Solutions)

Standalone, domain-agnostic Audit Trail System based on `Audit_Trail_Service_Design.docx` (v1.0).

## Structure

- `migrations/` — PostgreSQL DDL (`001_init_audit_trail.sql`) with range-partitioned `audit_trail` table, indexes, `DEFAULT` safety partition, and least-privilege `audit_service_role` (INSERT/SELECT only).
- `docker-compose.yml` — Optional PostgreSQL 16 Docker setup (port `5433`) if you don't use a local PostgreSQL instance.
- `audit-trail-service/` — Standalone Express + TypeScript REST API (`POST /api/v1/audit-trail-events`, `POST /api/v1/audit-trail-events/batch`, `GET /api/v1/audit-trail-events`, `GET /health`).
- `audit-trail-client/` — `@aw-utils/audit-trail-client` npm package (`createAuditTrailClient`, `saveAuditTrail`, `saveAuditTrailBatch`, `queryAuditTrail`) with non-blocking failure fallback.
- `simulation/` — Standalone `AuditTrailSimulator` demo runner (`npm run simulate` from `audit-trail-service/`) covering 8 live scenarios.

## Quick Start

1. **PostgreSQL Setup (Local PostgreSQL `5432` — Recommended):**
   - Create database `audit_trail_db` and run `migrations/001_init_audit_trail.sql` on your local PostgreSQL (`localhost:5432`).
   - *(Optional, if using Docker instead of local Postgres: `docker compose up -d` and set port `5433` in `audit-trail-service/.env`.)*

2. **Start `audit-trail-service`:**
   ```bash
   cd audit-trail-service
   copy .env.example .env
   npm install
   npm run dev
   ```

3. **Build `@aw-utils/audit-trail-client`:**
   ```bash
   cd audit-trail-client
   npm install
   npm run build
   ```

4. **Run Automated Tests & Live Simulation (from `audit-trail-service/`):**
   - **Unit + Integration Tests (Jest + Supertest):**
     ```bash
     npm test
     ```
   - **Live Simulation Demo (with `npm run dev` running in another terminal):**
     ```bash
     npm run simulate
     ```
     Runs 8 end-to-end scenarios (`AuditTrailSimulator`) including health check, single/duplicate idempotency, batch upload, query + `[REDACTED]` masking, `401`/`403` security checks, and offline fallback.
