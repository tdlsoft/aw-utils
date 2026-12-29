# Ticketing Module Application — End-to-End Implementation Steps

**References:** `ticketing_architecture.md` · `ticketing_requirements.md` · `frontend_ticketing_architecture.md`  
**Version:** 1.0  
**Date:** 22 December 2026  

A concise, ordered execution plan to build and ship **`ticketing-engine`** (NPM package) + **`ticketing-backend`** (NestJS + Sequelize + Umzug + PostgreSQL) first, followed by **`ticketing-frontend`** (Next.js App Router PWA + TanStack Query).

---

## Phase 1: `ticketing-engine` (NPM Package) & Database Foundation
1. **Bootstrap `ticketing-engine`:** Initialize TypeScript (`strict: true`) NPM package with `sequelize`, `sequelize-typescript`, `umzug`, and Jest.
2. **Engine Initialization (`initTicketing`):** Expose `initTicketing({ sequelize, schema })` so the host application passes the PostgreSQL/Sequelize connection at startup (never opening a separate hidden pool).
3. **Database Schema & Umzug Migrations:** Write forward-only SQL migrations (under `pg_advisory_lock`) in the `ticketing` schema for all 11 tables:
   - Global Master: `template_library`, `template_library_items`, `template_library_dependency`
   - Tenant Master: `tenant_task_templates`, `tenant_task_template_items`, `task_template_dependency`
   - Runtime & Activity: `task`, `ticket`, `ticket_dependency`, `ticket_approval`, `ticket_activity`
   - Include all `CHECK` constraints, partial `UNIQUE` indexes (`WHERE parent_id IS NULL`, `WHERE state = 'pending'`), performance indexes, and reporting SQL views.
4. **Seed Global Library:** Add Umzug/seed script for initial `template_library*` master templates using standardized codes (e.g., `customer_onboarding_DT_customer_ing`).
5. **Sequelize Models & Core `ctx` Functions:** Implement typed models and pure engine functions accepting `ctx = { tenantId, actor: { id, roles } }`:
   - Templates (`createTemplate`, `adoptTemplate`, `listTemplates`, `getTemplate`, DAG cycle validation)
   - Tasks (`createTask` template/ad-hoc, `listTasks`, single-pass `getTask` tree assembly)
   - Workflow (`transition` with `LOCK.UPDATE` / `FOR UPDATE`, `dryRun`, blocking, downward `hold`/`resume`, parent `auto_complete`, `addTicket` restricted to ad-hoc)
   - Approvals (`decideApproval`, `listPendingApprovals`, `overrideApprovals`)
   - Activity & Reporting (`addComment`, `getHistory`, `taskSummary`, `bottlenecks`, `approvals`, `overdue`)

---

## Phase 2: `ticketing-backend` (NestJS Host API)
6. **Bootstrap `ticketing-backend`:** Initialize NestJS (TypeScript `strict: true`), `@nestjs/sequelize`, `@nestjs/swagger`, `@nestjs/throttler`, `class-validator`, and install `ticketing-engine`.
7. **Startup Wiring, Config & Health:** Implement fail-fast env validation (`src/config/`), pass the Sequelize connection into `initTicketing({ sequelize, schema: 'ticketing' })` on boot, add `GET /health/live` & `GET /health/ready`, and wire `SIGTERM`/`SIGINT` graceful shutdown (`sequelize.close()`).
8. **Common Infrastructure:** Add `JwtAuthGuard`, `PermissionsGuard`, `@CurrentContext()` (building `ctx`), global `ValidationPipe`, `GlobalExceptionFilter` (uniform error envelope), pagination bounds (default `20`, max `100`), and correlation-ID logging interceptor.
9. **REST Controllers & OpenAPI Export:** Expose thin REST controllers wrapping `ticketing-engine` functions and generate `ticketing-backend/docs/openapi.yaml` from `@nestjs/swagger` decorators.

---

## Phase 3: Engine & Backend Testing (Jest)
10. **Engine Unit Tests (`test/unit/`):** Cover state transitions, DAG cycle detection, leaf-only progress math, `dryRun`, and `BR-001`–`BR-018` invariants.
11. **Integration & Concurrency Tests (`test/integration/`):** Run Jest + Supertest against a real Umzug-migrated PostgreSQL test DB to verify end-to-end scenarios (template adoption, blocking, cascading hold/resume, approval/override/reopen + `recheck`, cross-tenant isolation, and parallel `Promise.all` transitions under `LOCK.UPDATE`).

---

## Phase 4: Frontend Setup & Shell (`ticketing-frontend` — Deferred Until Backend Ready)
14. **Bootstrap `ticketing-frontend` & Contract Types:** Initialize Next.js 14+ App Router (`strict: true`), TanStack Query 5, `lucide-react`, `styles/tokens.css`, modular CSS, and generate `types/api.ts` from `openapi.yaml`.
15. **Core `lib/` & Shared UI:** Implement `lib/config.ts`, `lib/api-client.ts`, per-tab `sessionStorage` auth (`AuthProvider`, `AuthGuard`, `RoleGuard`), `lib/permissions.ts`, `lib/routes.ts`, `AdminShell`, `WorkspaceShell`, `ResponsiveList`, `Pagination`, `Modal`, `ConfirmDialog`, `StatusBadge`, and shared form inputs.
16. **PWA Shell:** Configure `app/manifest.ts`, `public/sw.js` (static shell only, zero API caching), `/offline`, and `PwaRegister`.

---

## Phase 5: Frontend Feature Screens (`ticketing-frontend`)
Build each feature in strict order (`types` → `api.ts` → `routes.ts` → sub-components → screen → thin `page.tsx`):
17. **Auth & Profile:** Login, password setup/reset, and session expiry handling.
18. **Templates (`features/templates/`):** Global library browser + Adopt action, custom tenant template builder, and template tree viewer.
19. **Tasks & Nested Tree (`features/tasks/`):** Task list (`ResponsiveList`), create task modal (template vs. ad-hoc), and task detail (`/tasks/[uuid]`) rendering the single-pass nested tree, leaf progress, blockers, and `recheck` badges.
20. **Tickets & Workflow Actions (`features/tickets/`):** "My Tickets" worklist, `start` / `hold` / `resume` / `reopen` actions, `complete` with `dryRun: true` + permanent-completion `ConfirmDialog`, and ad-hoc child ticket creation.
21. **Approvals & Activity (`features/approvals/`, `features/activity/`):** Pending approvals inbox, approve/reject/override modals, and `ticket_activity` timeline + comment drawer.
22. **Dashboards & Reports (`features/reports/`):** Admin dashboard KPIs, Staff home summary, and `taskSummary` / `bottlenecks` / `approvals` / `overdue` views.

---

## Phase 6: Verification & Release Readiness
23. **Frontend Tests & Checks:** Run Jest + React Testing Library unit/scenario tests, `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm run build`.
24. **Responsive & Role QA:** Verify every screen at **360 × 800**, **768**, **1024**, and **1440** across all roles (`PLATFORM_ADMIN`, `TENANT_ADMIN`, `MANAGER`, `STAFF`, `VIEWER`) with zero horizontal scroll.
25. **VPS Deployment & CI/CD Setup:** Provision Ubuntu VPS (`nvm`, Node.js, PM2, PostgreSQL, Nginx, Certbot SSL), configure `.env` on server, add GitHub Actions `.github/workflows/deploy.yml` (`scp-action` + `ssh-action`) for `ticketing-backend` (`dist/main.js`) and `ticketing-frontend` (`npm run build` + `pm2 start`), and run Umzug migrations.
26. **Production Smoke Check:** Verify `/health/live`, `/health/ready`, `pm2 status`, Nginx HTTPS routing, PWA installability, and end-to-end flow (adopt template → create task → transition → approve → complete).
