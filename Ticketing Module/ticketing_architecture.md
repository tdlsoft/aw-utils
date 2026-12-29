# Ticketing Module Application — System Architecture & Engineering Blueprint

**Document Title:** Ticketing Module Application — System Architecture & Engineering Standards  
**Companion Specification:** `ticketing_requirements.md` (Functional Requirements, Domain Model & Business Rules)  
**Version:** 1.0  
**Date:** 21 December 2026  
**Standard Stack:** Next.js 14+ (App Router) + NestJS (TypeScript) + PostgreSQL + Structured Logging  

---

## 1. Architectural Philosophy & System Topology

### 1.1 Core Engineering Tenets
1. **Multi-Tenant Isolation by Default:** Every tenant-scoped table, query, and API operation enforces `tenant_id` filtering derived from the authenticated request context—never from untrusted client payloads.
2. **Contract-First API Design:** OpenAPI v3 specifications and typed DTOs are the single source of truth between frontend clients, host integrations, and the Ticketing backend.
3. **Transactional Atomicity:** Every workflow transition (status updates, cascading holds, parent roll-ups, approval creation, and activity logging) executes inside a single PostgreSQL ACID transaction—all or nothing.
4. **Zero-N+1 Tree Loading:** Task and template hierarchies are fetched in a single flat query (`WHERE task_id = $1`) and assembled in memory via `parent_id` in one pass, ensuring query count stays constant regardless of nesting depth.
5. **Host-Agnostic Domain Boundary:** Host-application entities (customers, engagements, users) are referenced only by plain identifiers (`subject_type`, `subject_id`, `assignee_id`, `actor_id`) with zero cross-schema foreign keys.
6. **Immutable Auditability:** All mutations emit append-only records in `ticket_activity` sharing a single `action_id` UUID per user action, distinguishing `direct`, `cascade`, and `rollup` causes.

### 1.2 System Topology
```text
[ Next.js Portal / Host Applications ]
                 │  HTTPS / REST (JWT + Tenant Context)
                 ▼
[ API Gateway / Nginx Reverse Proxy ]
                 │
                 ▼
[ ticketing-backend (NestJS Host API) ]
  ├── Guards & Validation (JWT, RBAC, DTOs, @CurrentContext -> ctx)
  └── REST Controllers (Templates, Tasks, Tickets, Approvals, Reports)
                 │  calls NPM functions (ctx, payload)
                 ▼
[ ticketing-engine (NPM Package) ]
  ├── initTicketing({ sequelize, schema })  <-- receives DB connection from host
  ├── Domain Functions (Templates, Tasks, Workflow, Approvals, Reports)
  ├── Concurrency & Locking Layer (LOCK.UPDATE + DAG Cycle Checks)
  └── Sequelize Models & Repositories
                 │
                 ▼
[ PostgreSQL Database (ticketing schema) ]
  ├── Global Master: template_library, template_library_items, template_library_dependency
  ├── Tenant Master: tenant_task_templates, tenant_task_template_items, task_template_dependency
  └── Runtime & Audit: task, ticket, ticket_dependency, ticket_approval, ticket_activity
```

### 1.3 Architectural Boundary: Architecture vs. Requirements
- **`ticketing_architecture.md` (This Document):** Defines system topology, application modules, end-to-end execution flow, technology stack, layered backend structure, API response/error envelopes, PostgreSQL concurrency and migration rules, security controls, coding standards, ADRs, and prohibited anti-patterns.
- **`ticketing_requirements.md` (Companion Document):** Defines business actors and RBAC, complete table/column dictionaries, workflow state transitions, dependency/hold/approval/reopen rules, REST endpoint contracts, formal business rules (`BR-001` to `BR-018`), and reporting metrics.

### 1.4 Engine & Backend Application Modules
Core workflow logic lives in the **`ticketing-engine`** NPM package (initialized via `initTicketing({ sequelize, schema })` with the host's DB connection), while **`ticketing-backend`** (NestJS) exposes authenticated REST endpoints that build `ctx = { tenantId, actor: { id, roles } }` and invoke engine functions:

| Component / Module | Layer | Owned Tables | Core Responsibility |
| :--- | :--- | :--- | :--- |
| **`initTicketing({ sequelize, schema })`** | `ticketing-engine` | — | Receives the host PostgreSQL/Sequelize connection at startup and binds engine models/queries to the `ticketing` schema. |
| **Template Library** | `ticketing-engine` | `template_library`, `template_library_items`, `template_library_dependency` | Manages global seeded master templates and dependency blueprints shared across tenants. |
| **Tenant Templates** | `ticketing-engine` | `tenant_task_templates`, `tenant_task_template_items`, `task_template_dependency` | Copies global templates into tenant space (`adopt`) and manages custom tenant-level templates. |
| **Tasks** | `ticketing-engine` | `task` | Creates template-based or ad-hoc tasks linked to host subjects (`subject_type`, `subject_id`) and loads full task trees. |
| **Tickets & Workflow Engine** | `ticketing-engine` | `ticket`, `ticket_dependency` | Executes `transition` (`start`, `complete`, `hold`, `resume`, `reopen`), `dryRun` previews, DAG cycle checks, cascading holds, and parent auto-completion. |
| **Approvals** | `ticketing-engine` | `ticket_approval` | Manages pending approval requests, approval inbox queries, and `approve` / `reject` / `override` decisions. |
| **Activity & Comments** | `ticketing-engine` | `ticket_activity` | Writes immutable audit entries (`direct`, `cascade`, `rollup`) sharing one `action_id` per action and manages comments. |
| **Reporting** | `ticketing-engine` | SQL Views | Serves `taskSummary`, `bottlenecks`, `approvals`, and `overdue` analytics. |
| **REST API & RBAC Layer** | `ticketing-backend` | — | Verifies JWTs, extracts `ctx`, validates DTOs, enforces rate limits/pagination, and exposes REST endpoints. |

### 1.5 High-Level End-to-End Execution Flow
1. **Template Setup:** Global blueprints are seeded in `template_library`. Each tenant adopts needed templates into `tenant_task_templates` (or creates custom templates) without modifying global data.
2. **Task Instantiation:** A user or host module creates a `task` for a subject—either from a `templateCode` (cloning all items and dependencies into `ticket` + `ticket_dependency` starting at `new`) or ad-hoc (one root `ticket` where manual children can be added later).
3. **Execution & Dependency Enforcement:** Staff transition leaf tickets (`new` → `in_progress` → `completed`). Blocked tickets cannot start or complete until all prerequisites on themselves and their ancestors are `completed`.
4. **Holds, Approvals, Roll-Ups & Reopening:**
   - `hold` pauses a ticket and cascades `on_hold` to unfinished descendants; `resume` restores only items held by that same action.
   - Completing an approval-gated ticket moves it to `pending_approval` until approved, rejected, or overridden.
   - Completing all children automatically rolls up completion to the parent (unless `auto_complete = false` after rejection or reopen).
   - Completed child tickets can be reopened while the root task is active, flagging started/completed downstream dependents with `recheck`.
5. **Permanent Completion & Audit:** Once the root ticket reaches `completed`, the task is permanently read-only (except comments). Every mutation commits atomically with correlated `ticket_activity` rows.

---

## 2. Technology Stack & Configuration Contract

### 2.1 Full Stack Technology Matrix
| Layer | Technology | Responsibility |
| :--- | :--- | :--- |
| **Frontend Portal** | Next.js 14+ (App Router), React, TypeScript | Task boards, nested ticket trees, approval inbox, template builder |
| **Backend API** | Node.js 20 LTS, NestJS, TypeScript (Strict) | REST controllers, DTO validation, workflow engine, RBAC guards |
| **Database** | PostgreSQL 15+ | Relational storage, partial unique indexes, row-level locking, SQL views |
| **DB Access & Migrations** | Sequelize (`@nestjs/sequelize`, `sequelize-typescript`) + Umzug | Parameterized queries, explicit transactions, `LOCK.UPDATE`, advisory-locked SQL migrations |
| **Validation & Contract** | `class-validator` + `class-transformer` + `@nestjs/swagger` | Request DTO enforcement and OpenAPI v3 generation at API boundaries |
| **Testing** | Jest + Supertest | Core unit tests and scenario-based integration/concurrency tests against PostgreSQL |
| **Observability** | Structured JSON/Text Logger + `x-correlation-id` | Request tracing, error stacks, PII redaction |

### 2.2 Environment & Configuration Contract
All runtime configuration is validated at application startup (fail-fast). The server must refuse to boot if any required variable is missing or malformed:
- `NODE_ENV`: `'development' | 'staging' | 'production'`
- `PORT`: Listening port (e.g., `3000`)
- `DATABASE_URL`: PostgreSQL connection string (`ticketing` schema)
- `JWT_PUBLIC_KEY` / `JWT_SECRET`: Token verification credential
- `LOG_LEVEL`: `'debug' | 'info' | 'warn' | 'error' | 'fatal'`
- `CORS_ORIGINS`: Comma-separated allowlisted origins

### 2.3 Repository Structure (Engine Package + Backend Host)
The backend ecosystem is split into two separate repositories:
1. **`@aw-utils/ticketing` (`ticketing-engine/`):** Standalone NPM package containing all Sequelize models, Umzug migrations, workflow engine, and pure `ctx`-based domain functions.
2. **`ticketing-backend/`:** Thin NestJS host application that installs `@aw-utils/ticketing` (`npm install @aw-utils/ticketing`), passes its Sequelize connection to `initTicketing(...)`, and exposes authenticated REST endpoints.

#### Repository 1: `ticketing-engine/` *(Standalone NPM Package: `@aw-utils/ticketing`)*
```text
ticketing-engine/                        # Standalone NPM Package (@aw-utils/ticketing)
  package.json                           # Exports compiled JS + TypeScript types (zero NestJS/HTTP deps)
  src/
    index.ts                             # Public exports: initTicketing + domain functions + error classes
    init.ts                              # initTicketing({ sequelize, schema }) binding DB connection
    types/                               # TicketingContext (ctx), DTOs, status/approval unions
    errors/                              # DomainError & standard codes (BLOCKED, HELD_BY_PARENT, ...)
    models/                              # sequelize-typescript models (template_library*, tenant_*, task, ticket*)
    migrations/                          # Umzug forward-only SQL migrations for the ticketing schema
    seeds/                               # Global template_library* seed scripts
    modules/
      workflow-rules.ts                  # Pure DAG cycle check, single-pass buildTaskTree, blockers, leaf progress
      template-library/                  # template-library.engine.ts (listLibraryTemplates, getLibraryTemplate)
      tenant-templates/                  # tenant-templates.engine.ts (adoptTemplate, createTemplate, list/get)
      tasks/                             # tasks.engine.ts (createTask, getTask, listTasks, recheck calculation)
      tickets/                           # tickets.engine.ts (transition, LOCK.UPDATE, dryRun, hold/rollup, add/update/list)
      approvals/                         # approvals.engine.ts (decideApproval, listPendingApprovals)
      activity/                          # activity.engine.ts (addComment, getHistory, recordActivity)
      reports/                           # reports.engine.ts (taskSummary, bottlenecks, approvals, overdue via ORM)
  test/
    unit/workflow-rules.spec.ts          # Workflow, DAG cycle, roll-up & recheck unit tests (Jest)
    integration/                         # PostgreSQL concurrency/locking scenario tests (Jest)
```

#### Repository 2: `ticketing-backend/` *(NestJS Host REST Application)*
```text
ticketing-backend/                       # NestJS Host REST Application (imports @aw-utils/ticketing)
  package.json                           # Depends on "@aw-utils/ticketing"
  src/
    main.ts                              # Bootstrap, global ValidationPipe, CORS, Swagger/OpenAPI
    app.module.ts                        # Root module wiring config, database, guards, and REST controllers
    config/                              # Fail-fast env validation schema & typed config service
    common/
      decorators/                        # @CurrentContext() -> builds ctx = { tenantId, actor: { id, roles } }
      dto/                               # Shared PaginationQueryDto (page, pageSize <= 100)
      filters/                           # Global exception filter -> maps DomainError to uniform JSON envelope
      guards/                            # JwtAuthGuard, PermissionsGuard
      interceptors/                      # Response envelope formatter & correlation-id logger interceptor
    database/
      database.module.ts                 # Owns Sequelize pool; calls initTicketing({ sequelize, schema: 'ticketing' })
    modules/                             # NestJS Feature Modules (module + controller + service + dto):
      health/                            # health.module.ts, health.controller.ts (/health/live, /health/ready)
      templates/                         # templates.module.ts, templates.controller.ts, templates.service.ts, templates.dto.ts
      tasks/                             # tasks.module.ts, tasks.controller.ts, tasks.service.ts, tasks.dto.ts
      tickets/                           # tickets.module.ts, tickets.controller.ts, tickets.service.ts, tickets.dto.ts
      approvals/                         # approvals.module.ts, approvals.controller.ts, approvals.service.ts, approvals.dto.ts
      reports/                           # reports.module.ts, reports.controller.ts, reports.service.ts
  test/
    health-and-envelope.spec.ts          # GlobalExceptionFilter, PermissionsGuard & PaginationQueryDto tests
    integration/                         # Jest + Supertest HTTP, JWT/RBAC & rate-limit E2E tests
  docs/
    openapi.yaml                         # Contract-first OpenAPI v3 spec
```

---

## 3. Backend Architecture & API Standards

### 3.1 Four-Layer Unidirectional Flow
Dependencies flow strictly downward. Lower layers never import from upper layers:
1. **Controller Layer:** Extracts authenticated `RequestContext` (`tenantId`, `actorId`, `roles`, `correlationId`), validates DTOs, delegates to the Service layer, and formats the uniform response envelope. Contains zero business logic or SQL.
2. **Engine Layer (`@aw-utils/ticketing`):** Orchestrates transactions, acquires `LOCK.UPDATE` row locks, enforces workflow rules (`BR-001`–`BR-018`), resolves cascading/roll-up effects, and records `ticket_activity`.
3. **Repository / Data Access Layer:** Executes parameterized PostgreSQL queries scoped by `tenant_id`. Never contains workflow branching.
4. **Database Schema Layer:** Enforces structural integrity (`PK`, `FK`, `CHECK`, partial `UNIQUE` indexes).

### 3.2 Uniform Response & Error Envelope
Every REST endpoint returns one deterministic JSON structure.

**Success Response:**
```json
{
  "success": true,
  "data": { },
  "meta": {
    "correlationId": "req-99aa11bc",
    "timestamp": "2026-12-21T13:30:00.000Z"
  }
}
```

**Error Response:**
```json
{
  "success": false,
  "error": {
    "code": "BLOCKED",
    "message": "Cannot start ticket because prerequisite item 'Collect PAN' is not completed.",
    "details": {
      "ticketId": 1042,
      "blockedBy": [{ "id": 1040, "title": "Collect PAN", "status": "in_progress" }]
    }
  },
  "meta": {
    "correlationId": "req-99aa11bc",
    "timestamp": "2026-12-21T13:30:00.000Z"
  }
}
```

**Standard Domain Error Codes:**
`NOT_FOUND`, `FORBIDDEN`, `INVALID_INPUT`, `INVALID_TEMPLATE`, `INVALID_TRANSITION`, `BLOCKED`, `HELD_BY_PARENT`, `APPROVAL_REQUIRED`, `TICKET_COMPLETED`, `TEMPLATE_ITEMS_ONLY`, `DEPENDENCY_CYCLE`.

### 3.3 Pagination, Query Limits & Rate Limiting
- **Pagination Caps:** All list and report endpoints enforce `page >= 1` (default `1`) and `pageSize` defaulting to **`20`** with a hard maximum cap of **`100`**. Requests exceeding `pageSize = 100` are rejected with `400 INVALID_INPUT`.
- **Tree & Report Guardrails:** Single-pass task tree loads are scoped to one `task_id` per request; reporting queries use indexed SQL views and must include `tenant_id` (plus date-range filters where applicable).
- **Rate Limiting:** Apply NestJS `@nestjs/throttler` rate limits per IP/tenant on API endpoints, with stricter limits on heavy reporting endpoints (`/reports/*`) to prevent unbounded query load.

---

## 4. Database Design, Concurrency & Migrations (PostgreSQL)

### 4.1 Three-Tier Schema Architecture
All ticketing tables reside in a dedicated PostgreSQL schema (`ticketing`):
1. **Global Master Library (3 Tables):** `template_library`, `template_library_items`, `template_library_dependency` — seeded platform-wide blueprints; tenants copy from here without mutating global records.
2. **Tenant Template Catalog (3 Tables):** `tenant_task_templates`, `tenant_task_template_items`, `task_template_dependency` — tenant-owned copies (or custom templates) editable freely per tenant.
3. **Task & Ticket Runtime + Activity (5 Tables):** `task`, `ticket`, `ticket_dependency`, `ticket_approval`, `ticket_activity`.

### 4.2 Entity & Constraint Conventions
- **Surrogate Primary Keys:** Every entity table (except composite-PK join tables `*_dependency`) uses `id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY`.
- **Audit Columns:** All mutable tables include `created_by bigint NOT NULL`, `updated_by bigint NULL`, `created_at timestamptz NOT NULL DEFAULT now()`, and `updated_at timestamptz NOT NULL DEFAULT now()`.
- **Database-Enforced Invariants:**
  - `CHECK (parent_id IS NULL OR parent_id <> id)` on all self-referencing item/ticket tables.
  - `CHECK (item_id <> depends_on_id)` on all dependency tables.
  - `UNIQUE (task_id) WHERE parent_id IS NULL` on `ticket` (guarantees exactly one root ticket per task).
  - `UNIQUE (item_id) WHERE state = 'pending'` on `ticket_approval` (at most one active pending approval per ticket).
- **Canonical Status & State Constraints:**
  - `ticket.status`: `'new' | 'in_progress' | 'pending_approval' | 'on_hold' | 'completed'` (`DEFAULT 'new'`).
  - `ticket_approval.state`: `'pending' | 'approved' | 'rejected' | 'overridden' | 'cancelled'` (`DEFAULT 'pending'`).
- **Template Code Naming Convention:**
  - Use structured, self-describing codes in `template_library.code` and `tenant_task_templates.code` following `<process>_<dept>_<scope>` (e.g., `customer_onboarding_DT_customer_ing` for Direct Tax customer identification documents), ensuring predictability across host services and reports.

### 4.3 Concurrency Control & Pessimistic Row Locking
To prevent race conditions when two users modify the same task concurrently (e.g., completing sibling items simultaneously or holding while completing):
1. **Task-Level Serialization Lock:** Every write operation (`transition`, `addTicket`, `updateTicket`, `decideApproval`) begins a transaction and acquires a row lock on the parent `task` row first:
   ```sql
   SELECT id FROM ticketing.task WHERE id = $1 AND tenant_id = $2 FOR UPDATE;
   ```
2. **Single-Pass Tree & Dependency Load:** Inside the lock, load all `ticket` rows (`WHERE task_id = $1 ORDER BY sequence, id`) and `ticket_dependency` rows in two flat queries.
3. **In-Memory Evaluation & Flush:** Evaluate all blocking, hold, approval, and roll-up rules against the in-memory tree, then persist modified rows and `ticket_activity` entries before committing.
4. **DAG Cycle Prevention:** Before inserting a dependency edge `(item_id, depends_on_id)`, run a recursive CTE or in-memory BFS/DFS from `depends_on_id` to verify `item_id` is not reachable; reject with `DEPENDENCY_CYCLE` if a cycle would form.

### 4.4 Performance Indexing Strategy
| Table | Index Definition | Purpose |
| :--- | :--- | :--- |
| `ticket` | `(task_id, sequence, id)` | Single-pass tree retrieval |
| `ticket` | `UNIQUE (task_id) WHERE parent_id IS NULL` | Enforce single root ticket per task |
| `ticket` | `(tenant_id, assignee_id, status)` | "My Tickets" worklist queries |
| `ticket` | `(tenant_id, due_at) WHERE status <> 'completed'` | Overdue & SLA alerts |
| `ticket_approval` | `UNIQUE (item_id) WHERE state = 'pending'` | Single active approval & approval inbox |
| `ticket_activity` | `(ticket_id, id)` and `(task_id, id)` | Chronological history & timeline |
| `task` | `(tenant_id, subject_type, subject_id)` | Lookup tasks by host entity |

### 4.5 Automated Database Migrations (Umzug)
- Schema evolution uses versioned, forward-only **Umzug** SQL migrations executed under a **PostgreSQL advisory lock** (`pg_advisory_lock`) at deployment/boot time.
- Destructive runtime auto-sync (`sequelize.sync({ alter: true })` or `sequelize.sync({ force: true })`) is strictly forbidden.
- Every migration must create explicit PostgreSQL constraints, partial unique indexes, and `CHECK` constraints directly in SQL.

---

## 5. Security Measures & Access Control

### 5.1 Authentication & Tenant Isolation
- All API endpoints require a valid signed JWT (or service-to-service token) verified at the API guard layer.
- `tenantId`, `actorId`, and `roles` are extracted exclusively from verified token claims into a request-scoped `RequestContext`.
- Every repository query requires `tenantId` as an explicit parameter and includes `WHERE tenant_id = $tenantId`.

### 5.2 Role-Based Access Control (RBAC)
- Authorization guards check role capabilities before entering workflow execution (e.g., `approver_role` match for `decideApproval`, override permission for `overrideApprovals`, template admin role for editing `tenant_task_templates`).
- Unprivileged cross-tenant or unauthorized actions fail immediately with `403 FORBIDDEN`.

### 5.3 Input Validation, Rate Limiting & Auditability
- Strict DTO whitelisting (`forbidNonWhitelisted: true`) rejects unexpected fields.
- Parameterized SQL queries prevent SQL injection.
- Every state change writes an immutable `ticket_activity` record with `actor_id`, `action_id`, `cause`, `changes` (old/new JSON), and optional `comment`.
- Technical logs emit structured entries carrying `correlationId`, `tenantId`, `actorId`, and `action` without logging sensitive tokens or PII.

---

## 6. Testing Strategy (Jest)

All automated backend tests use **Jest** (and **Supertest** for HTTP integration tests), organized into two suites:

1. **Core Functionality Unit Tests (`test/unit/`):**
   - Pure domain and workflow-engine tests with mocked repositories: state transitions (`new` → `in_progress` → `pending_approval` → `on_hold` → `completed`), DAG cycle detection (`DEPENDENCY_CYCLE`), leaf-only progress calculation, and `dryRun` simulation.
2. **Scenario-Based Integration & Concurrency Tests (`test/integration/`):**
   - Executed via **Jest + Supertest** against a dedicated **PostgreSQL** test database (migrated via Umzug) covering end-to-end business scenarios:
     - *Template Adoption & Instantiation:* Copying from `template_library` to `tenant_task_templates`, creating template-based vs. ad-hoc tasks, and verifying template edits do not alter active tasks.
     - *Blocking & Cascading Holds:* Blocking child start/complete on unfinished prerequisites, downward `hold`, and selective `resume` via `hold_source_id`.
     - *Approvals, Overrides & Reopen:* `pending_approval` gate, rejection setting `auto_complete = false`, authorized override with mandatory comment, reopening completed items, and `recheck` flags on downstream dependents.
     - *Concurrency & Isolation:* Parallel `Promise.all` transitions on sibling tickets in the same task verifying `LOCK.UPDATE` (`FOR UPDATE`) serialization without deadlocks or double roll-ups, plus cross-tenant isolation (`404`/`403`).

---

## 7. Operational Health Checks & Graceful Shutdown

1. **Health Check Endpoints (Unauthenticated, Internal/Probe Use):**
   - **`GET /health/live`:** Lightweight liveness probe returning `200 OK` when the Node.js event loop is responsive.
   - **`GET /health/ready`:** Readiness probe executing a fast PostgreSQL ping (`SELECT 1` via Sequelize); returns `200 OK` when DB is reachable or `503 Service Unavailable` if the database connection fails.
2. **Graceful Shutdown (`SIGTERM` / `SIGINT`):**
   - On `SIGTERM` / `SIGINT`, NestJS `enableShutdownHooks()` stops accepting new HTTP connections, waits for in-flight requests/transactions to finish, flushes structured logs, and closes the Sequelize/PostgreSQL connection pool (`sequelize.close()`) cleanly before exiting.

---

## 8. Deployment & CI/CD (`ticketing-backend` — VPS, PM2, Nginx, SSL & GitHub Actions)

### 8.1 Server & Runtime Setup (Ubuntu VPS)
- **Runtime:** Node.js 20 LTS via `nvm`, managed by **PM2** (`npm install -g pm2`, `pm2 save && pm2 startup`), with **PostgreSQL 15+** and **Nginx** reverse proxy + **Certbot** (Let's Encrypt HTTPS).
- **Backend Build & Start (`ticketing-backend/`):**
  ```bash
  npm install
  npm run build                       # compiles NestJS to dist/
  # Run Umzug forward-only migrations before starting
  pm2 start dist/main.js --name ticketing-backend
  pm2 save
  ```
- **Nginx Reverse Proxy (`/etc/nginx/sites-available/ticketing.conf`):** Routes HTTPS (`80`/`443` via `certbot --nginx`) traffic from `api.yourdomain.com` to `http://127.0.0.1:8000` (backend) and `app.yourdomain.com` to `http://127.0.0.1:3000` (frontend).

### 8.2 GitHub Actions CI/CD (`.github/workflows/deploy.yml`)
- **Secrets:** `PROD_HOST`, `PROD_USER`, `PROD_PASSWORD` (or `PROD_SSH_KEY`), `PROD_PORT` (and `DEV_*` equivalents for `develop`).
- **Pipeline on push to `main`:**
  1. Checkout code and strip `.git` / `.github`.
  2. Transfer files to `/root/app/ticketing-backend` via `appleboy/scp-action`.
  3. SSH via `appleboy/ssh-action` to run `npm install`, `npm run build`, execute Umzug migrations, `pm2 restart ticketing-backend`, and verify `curl -f http://127.0.0.1:8000/health/ready`.

---

## 9. Coding Standards, ADRs & Prohibited Anti-Patterns

### 9.1 Engineering & Coding Standards
- **Language:** TypeScript (`strict: true`, no implicit `any`).
- **Naming:** `snake_case` for PostgreSQL tables and columns; `camelCase` for TypeScript variables/properties and JSON API payloads; `PascalCase` for classes, DTOs, and interfaces.
- **Dry-Run Support:** `transition` supports `dryRun: true`, running full validation and roll-up calculation inside a rolled-back transaction (or read-only simulation) so the UI can warn users before permanent task completion.
- **No Side Effects Inside Transactions:** Outbound notifications, webhooks, or emails must only be dispatched *after* the PostgreSQL transaction commits.

### 9.2 Architectural Decision Records (ADRs)
- **ADR-001 (Root Ticket Pattern):** Every `task` owns one root `ticket` (`parent_id IS NULL`). The root ticket's status *is* the task's overall status, unifying status rules, roll-ups, and activity history across all tree levels.
- **ADR-002 (Task-Row Pessimistic Locking):** Locking `task` (`FOR UPDATE`) via Sequelize `LOCK.UPDATE` instead of locking individual `ticket` rows prevents deadlocks during multi-row downward cascades and upward parent roll-ups.
- **ADR-003 (Separate Global vs. Tenant Template Tables):** Copying `template_library*` into `tenant_task_templates*` isolates tenant customizations from platform-wide template updates and preserves historical comparability.
- **ADR-004 (`completed` as Sole Terminal State):** Mistaken or cancelled items are moved to `completed` with a mandatory explanatory comment.

### 9.3 Prohibited Anti-Patterns
1. **NEVER** fetch nested `ticket` trees recursively (one SQL query per depth level). Always fetch flat by `task_id` and build in memory.
2. **NEVER** use `sequelize.sync({ alter: true })` or `sequelize.sync({ force: true })` in any environment; always use Umzug migrations.
3. **NEVER** mutate `ticket` status directly in a controller or ad-hoc SQL, bypassing workflow guards, dependency checks, locking, or `ticket_activity`.
4. **NEVER** modify `template_library*` rows during tenant onboarding or task execution.
5. **NEVER** add foreign keys from `ticketing` tables to host application tables (`users`, `clients`, `engagements`).
6. **NEVER** omit `tenant_id` in any tenant-scoped `SELECT`, `UPDATE`, or `DELETE` query.
7. **NEVER** perform outbound HTTP calls or enqueue external notifications before the database transaction commits.
8. **NEVER** create a hidden DB connection pool inside `ticketing-engine` from `.env`; always receive the connection from the host application via `initTicketing({ sequelize, schema })`.
