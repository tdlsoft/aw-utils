# Ticketing Module — End-to-End Flow & Code Walkthrough

This document explains how **`ticketing-backend` (`ticketing-service`)** works end to end — from server startup to database transactions, status transitions, error handling, and response formatting. Use it as your reference whenever you need to explain **any file or code block** in the module.

---

## 1. High-Level Request & Layer Architecture

Every HTTP request flows through the same predictable pipeline:

```mermaid
flowchart TD
    A["Client / Simulator / Frontend"] --> B["NestJS Express Server (src/main.ts)"]
    B --> C["ThrottlerGuard (120 req / 60s)"]
    C --> D["JwtAuthGuard (x-api-key OR Bearer JWT)"]
    D --> E["PermissionsGuard (@RequirePermissions / @RequireRoles)"]
    E --> F["ValidationPipe (class-validator + transform)"]
    F --> G["Feature Controller (src/modules/*/*.controller.ts)"]
    G --> H["Feature Service (src/modules/*/*.service.ts)"]
    H --> I["Core Engine (src/engine/modules/*/*.engine.ts)"]
    I --> J["Sequelize Models (schema: 'ticketing')"]
    J --> K["PostgreSQL"]
    I -.->|"Returns data"| L["ResponseEnvelopeInterceptor"]
    L --> M["{ success: true, data, meta }"]
    I -.->|"Throws AppError / Error"| N["GlobalExceptionFilter"]
    N --> O["{ success: false, error, meta }"]
```

**Separation of concerns:**
- **Controllers** (`src/modules/*/*.controller.ts`) define routes, guards, and Swagger metadata.
- **Services** (`src/modules/*/*.service.ts`) are thin wrappers delegating straight to engine functions.
- **Core Engine** (`src/engine/`) holds **100% of business rules, transactions, locking, and database access**. It has zero dependency on NestJS or HTTP.

---

## 2. Startup & Bootstrap Flow

When you run `npm run start:dev` or `node dist/main.js`:

### 2.1 `src/main.ts`
1. Calls `loadEnvConfig()` ([env.config.ts](file:///d:/OFFICE%20WORK/SKJ/Ticketing%20Module/ticketing-backend/src/config/env.config.ts)) — reads `.env` without needing `dotenv`, **fails fast** if `DATABASE_URL` or `JWT_SECRET` is missing, and validates `PORT`.
2. Creates the NestJS app from `AppModule` ([app.module.ts](file:///d:/OFFICE%20WORK/SKJ/Ticketing%20Module/ticketing-backend/src/app.module.ts)).
3. Enables:
   - `app.enableShutdownHooks()` — triggers `OnModuleDestroy` on `SIGTERM`/`SIGINT` so the PostgreSQL pool closes cleanly.
   - `app.enableCors({ origin: config.corsOrigins, credentials: true })`.
   - Global `ValidationPipe` with:
     - `whitelist: true` — strips unknown JSON fields.
     - `forbidNonWhitelisted: true` — rejects requests with unexpected fields (`400`).
     - `transform: true` — converts query strings like `?page=1` into numbers.
4. Sets up Swagger docs at `/api/docs`.
5. Starts listening on `config.port` (default `8000`).

### 2.2 `src/app.module.ts`
- Imports `ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }])` (rate limit: 120 requests/min).
- Imports `DatabaseModule` (`@Global()`, shared everywhere) and all 7 feature modules:
  - `HealthModule`, `TemplatesModule`, `TasksModule`, `TicketsModule`, `ApprovalsModule`, `ReportsModule`, `DirectTicketModule`.
- Registers 3 global providers:
  - `APP_GUARD`: `ThrottlerGuard`
  - `APP_FILTER`: `GlobalExceptionFilter`
  - `APP_INTERCEPTOR`: `ResponseEnvelopeInterceptor`

### 2.3 `src/database/database.module.ts` & `@aw-utils/ticketing-engine`
1. Creates a single `Sequelize` instance pointing to `DATABASE_URL` (`dialect: 'postgres'`, `logging: false`).
2. `onModuleInit()` runs:
   - `await initTicketing({ sequelize: this.sequelize, schema: 'ticketing' })` — registers all Sequelize models on the host's connection under the `ticketing` PostgreSQL schema.
   - `initTicketing` then applies the engine's pending Umzug schema migrations.
   - `await runSeedMigrations(this.sequelize)` loads each new `.xlsx` or `.csv` file in `seeds/data/` into the template library, once per database.
3. `onModuleDestroy()` calls `this.sequelize.close()` during graceful shutdown.

---

## 3. Security & Global Pipeline Files

### 3.1 `src/common/guards/jwt-auth.guard.ts`
Runs on all protected endpoints (`/api/v1/*`). Supports **two** auth modes in order:
1. **`x-api-key` header** (server-to-server integration): looks up the key in `SERVICE_API_KEYS` env var (`key:tenantId:ORGANIZATION|INDIVIDUAL`). If matched, attaches `req.ticketingContext = { tenantId, actor: { id: 0, roles: ['TENANT_ADMIN'] } }`.
2. **`Authorization: Bearer <token>` header** (portal users): verifies the JWT using `JWT_SECRET`, extracts `{ sub, tenantId, roles, permissions }`, and sets `req.ticketingContext = { tenantId: Number(decoded.tenantId), actor: { id: Number(decoded.sub), roles } }`.
3. Missing/invalid credentials throw `UnauthorizedException` (`401`).

### 3.2 `src/common/guards/permissions.guard.ts`
Reads metadata attached by `@RequirePermissions(...)` and `@RequireRoles(...)` decorators:
- If no metadata is set, returns `true`.
- Checks `@RequireRoles` first — throws `403 ForbiddenException` if user lacks any required role.
- For `@RequirePermissions`, **`PLATFORM_ADMIN` and `TENANT_ADMIN` bypass granular permission checks**; other roles must have at least one matching key in `user.permissions`.

### 3.3 `src/common/interceptors/response-envelope.interceptor.ts`
Wraps **every successful response** into a standard envelope with a correlation ID:
1. Reads incoming `x-correlation-id` header or generates one via `randomUUID()`.
2. Mirrors it back on the HTTP response header `x-correlation-id`.
3. Checks if the handler already returned a paginated shape (`'data' in payload && 'meta' in payload`):
   - **If yes:** keeps `data` flat (avoids double-wrapping `data.data`) and merges `correlationId` + `timestamp` into existing `meta` (e.g., `{ page, pageSize, total, correlationId, timestamp }`).
   - **If no:** wraps the payload as `{ success: true, data: payload, meta: { correlationId, timestamp } }`.

### 3.4 `src/common/filters/global-exception.filter.ts` & `src/engine/errors/app-error.ts`
Catches **every thrown error** and converts it to `{ success: false, error: { code, message, details }, meta: { correlationId, timestamp } }`:
- **`AppError`** (from `src/engine/`): mapped directly using `STATUS_BY_CODE`:
  - `NOT_FOUND` → `404`
  - `FORBIDDEN` → `403`
  - `INVALID_INPUT`, `INVALID_TEMPLATE` → `400`
  - `INVALID_TRANSITION`, `BLOCKED`, `HELD_BY_PARENT`, `APPROVAL_REQUIRED`, `TICKET_COMPLETED`, `TEMPLATE_ITEMS_ONLY`, `DEPENDENCY_CYCLE` → `409`
- **`HttpException`** (NestJS validation/auth errors): uses its status code (`400`, `401`, `403`, `404`). Array validation messages are joined with `'; '`.
- **Anything else**: logs `[UnhandledException] <METHOD> <URL> (<correlationId>)` on the server and returns a safe `500 INTERNAL_ERROR` without leaking stack traces.

---

## 4. Core Engine Walkthrough (`src/engine/`)

Every engine function accepts `ctx: { tenantId, actor: { id, roles } }` as its first argument so **every query is tenant-isolated**.

### 4.1 `workflow-rules.ts` — Pure Graph & Tree Logic
Contains two pure (DB-free) functions:
- **`assertNoDependencyCycle(edges, itemId, dependsOnId)`**
  - Rejects self-dependency (`itemId === dependsOnId`).
  - Builds an adjacency list and runs **BFS starting at `dependsOnId`**.
  - If `itemId` is reachable from `dependsOnId`, adding `itemId -> dependsOnId` would form a cycle → throws `AppError('DEPENDENCY_CYCLE')`.
- **`buildTaskTree(meta, flatTickets, edges, recheckIds)`**
  - Converts flat DB rows into a nested tree rooted at the single ticket with `parentId === null`.
  - Runs **`propagateBlockers(node, ancestorBlockers)`** top-down: a ticket's `blockedBy` list combines its **own** incomplete prerequisites **plus** any incomplete prerequisites inherited from ancestors (`isBlocked = blockedBy.length > 0`).
  - Sorts children by `(sequence ASC, id ASC)`.
  - Computes **leaf-only progress**: `completedLeafCount / totalLeafCount` rounded to a percentage. (Parent nodes are excluded from the denominator because they roll up automatically.)

### 4.2 `template-library.engine.ts` — Global Master Templates
- `listLibraryTemplates(ctx)` — returns all active rows from `template_library`.
- `getLibraryTemplate(ctx, code)` — returns a master template with its `template_library_items` and `template_library_dependency` edges.

### 4.3 `tenant-templates.engine.ts` — Tenant Templates
- `adoptTemplate(ctx, { libraryCode, customCode?, customName? })` — inside one DB transaction:
  1. Verifies global template exists and target `code` isn't already taken by the tenant.
  2. Creates a `tenant_task_templates` row linked via `templateLibraryId`.
  3. Clones every `template_library_items` row in a map (`libToTenantItemId`), then executes a second pass to wire `parentId` to the new tenant item IDs.
  4. Clones all `template_library_dependency` edges into `task_template_dependency`.
- `createTemplate(ctx, input)` — creates a custom tenant template (`templateLibraryId = null`), enforces **exactly one root item** (`!i.parentKey`), rejects duplicate keys, and runs `assertNoDependencyCycle(...)` on every dependency edge before inserting.
- `listTemplates(ctx)` / `getTemplate(ctx, idOrCode)` — read tenant templates and their items/dependencies.

### 4.4 `tasks.engine.ts` — Task Creation & Tree Loading
- **`loadTaskTreeInTx(tenantId, taskId, transaction?)`**
  1. Loads `Task`, all `Ticket` rows for that task, and all `TicketDependency` edges.
  2. Derives **`recheckRequired`**: finds prerequisites that are not currently `completed`, checks `ticket_activity` for a past `status_changed` event where `old === 'completed' && new === 'in_progress'` (meaning it was reopened), and flags any started/completed dependent ticket.
  3. Passes everything into `buildTaskTree(...)` and returns the computed tree.
- **`createTask(ctx, input)`** — creates either:
  - A **template-based task** (`templateCode`): clones template items and dependencies into `ticket` and `ticket_dependency`.
  - An **ad-hoc task** (`title`, no `templateCode`): creates 1 `task` row (`tenantTaskTemplateId = null`) and 1 root `ticket` row (`parentId = null`).
  - Returns `{ task, tree, duplicateWarning }`.

### 4.5 `tickets.engine.ts` — State Machine (`transition`) & Child Tickets (`addTicket`)
This is the most critical file in the module.

#### How `transition(ctx, ticketId, input)` works step by step:
1. Looks up `initialTicket` scoped by `tenantId` (throws `404` if missing).
2. Opens a Sequelize **ACID transaction**.
3. Locks the parent `Task` row using **`lock: transaction.LOCK.UPDATE` (`SELECT ... FOR UPDATE`)**.
   - *Why:* Two concurrent requests modifying different tickets under the same task wait in line instead of causing race conditions in roll-up or hold logic.
4. Loads all tickets and dependencies for that task into in-memory maps (`byId`, `childrenByParent`, `nodeById`).
   - **Important detail:** PostgreSQL returns `BIGINT` IDs as **strings**, while route params are **numbers**. All map/set keys use `Number(...)` so `byId.get(Number(ticketId))` never returns `undefined`.
5. Guards: if `rootTicket.status === 'completed'`, throws `TICKET_COMPLETED` (completed tasks are permanently read-only).
6. Helper `setStatus(t, newStatus, cause, extraPatch)`: updates `ticket.status` and immediately writes an immutable row in `ticket_activity` with `cause` (`direct` | `cascade` | `rollup`), sharing one `actionId` UUID across the entire transaction.
7. Executes the requested `action`:
   - **`start`**: only from `new`; rejects if `isBlocked`. Moves ticket to `in_progress` (`cause: 'direct'`) and rolls up any `new` ancestors to `in_progress` (`cause: 'rollup'`).
   - **`complete`**: from `new` or `in_progress`; rejects if `isBlocked` or if any descendant depends on unfinished work outside the subtree.
     - If unapproved child tickets exist and `!overrideApprovals` → throws `APPROVAL_REQUIRED`.
     - If `overrideApprovals` is used → requires a non-empty `comment` and marks pending approvals `overridden`.
     - Cascades `completed` (`cause: 'cascade'`) to unfinished descendants.
     - If target itself has `requiresApproval && !overrideApprovals` → sets `pending_approval` and creates a `ticket_approval` row.
     - For **template-based tasks only**, walks up ancestors with `autoComplete === true`: if all children are `completed`, rolls up parent completion (or `pending_approval`).
   - **`hold`**: from `new | in_progress | pending_approval`. Saves `statusBeforeHold` and `holdSourceId = target.id`, then cascades `on_hold` to unfinished descendants not already on hold (sharing the same `holdSourceId`).
   - **`resume`**: only from `on_hold`. Fails with `HELD_BY_PARENT` if any ancestor is `on_hold`. Restores `statusBeforeHold` and resumes **only** descendants matching the same `holdSourceId`.
   - **`reopen`**: only from `completed`. Requires a non-empty `comment`. Rejects if `isBlocked` or ancestor is `on_hold`. Sets status to `in_progress`, **`autoComplete = false`**, and rolls up completed/pending ancestors back to `in_progress` (cancelling pending approvals).
8. **How `dryRun` works:** If `input.dryRun === true`, throws a private **`DryRunAbort`** error inside the transaction callback. Sequelize automatically **rolls back every DB write**, the outer `catch` intercepts `DryRunAbort`, and returns `{ ticket: initialTicket, wouldCompleteTask }` cleanly with zero mutations!

#### `addTicket(ctx, taskId, input)`:
- Locks the task row with `LOCK.UPDATE`.
- Rejects template-based tasks (`tenantTaskTemplateId !== null`) with **`TEMPLATE_ITEMS_ONLY` (`409`)**.
- Creates a child ticket under `parentId`.

### 4.6 `approvals.engine.ts`
- `decideApproval(ctx, approvalId, { decision, comment? })`:
  - Checks approval is `pending`, ticket belongs to `ctx.tenantId`, and actor has `item.approverRole` (else `403`).
  - `reject` requires a non-empty `comment`; moves ticket back to `in_progress` with `autoComplete = false`.
  - `approve` marks ticket `completed`, records `approval_decided` in `ticket_activity`, and runs parent auto-complete roll-up for template-based tasks.
- `listPendingApprovals(ctx, { page, pageSize })`: returns paginated pending approvals filtered to the caller's tenant and roles.

### 4.7 `activity.engine.ts`
- `recordActivity(params)`: internal helper called inside transactions to append immutable rows to `ticket_activity`.
- `addComment(ctx, ticketId, { comment })`: appends a `type: 'comment'` row (allowed even on completed tickets).
- `getHistory(ctx, { taskId?, ticketId?, type? })`: returns chronological (`id ASC`) activity entries for a task or ticket.

### 4.8 `reports.engine.ts` (100% Sequelize ORM — no raw SQL)
- `taskSummary(ctx)`: active vs completed counts, average and **P90** completion time per template code (`NO_TEMPLATE` for ad-hoc tasks).
- `bottlenecks(ctx)`: average active duration (`finishedAt - startedAt`) grouped by template item key.
- `approvals(ctx)`: request volume, pending count, and average decision turnaround grouped by `approverRole`.
- `overdue(ctx, { page, pageSize })`: paginated unfinished tickets where `dueAt < now()`.

---

## 5. REST API Modules Map (`src/modules/`)

| Module | Endpoint(s) | Delegates to |
| :--- | :--- | :--- |
| **`health`** | `GET /health/live`, `GET /health/ready` | `sequelize.query('SELECT 1')` |
| **`templates`** | `GET /api/v1/template-library[/:code]`<br>`POST /api/v1/templates/adopt`, `POST/GET /api/v1/templates[/:idOrCode]` | `template-library.engine.ts`, `tenant-templates.engine.ts` |
| **`direct-ticket`** | `POST /api/v1/direct-tickets` (`x-api-key` or JWT) | `createTask({ subjectType: 'individual', subjectId: requesterId, title, metadata })` |
| **`tasks`** | `POST /api/v1/tasks`, `GET /api/v1/tasks[/:id]`, `GET /api/v1/tasks/:taskId/history` | `tasks.engine.ts`, `activity.engine.ts` |
| **`tickets`** | `POST /api/v1/tasks/:taskId/tickets`, `PATCH /api/v1/tickets/:id`, `POST /api/v1/tickets/:id/transition`, `GET /api/v1/tickets`, `POST /api/v1/tickets/:id/comments` | `tickets.engine.ts`, `activity.engine.ts` |
| **`approvals`** | `GET /api/v1/approvals/pending`, `POST /api/v1/approvals/:id/decide` | `approvals.engine.ts` |
| **`reports`** | `GET /api/v1/reports/{task-summary,bottlenecks,approvals,overdue}` | `reports.engine.ts` |

---

## 6. Testing & Simulation Tools

| Command | File | Purpose |
| :--- | :--- | :--- |
| `npm run build` | `dist/` | Compiles TypeScript via Nest CLI |
| `npm test` | `test/*.spec.ts` | Jest unit & Supertest API tests (2 suites, 10 tests) |
| `npm run simulate` | [simulate-ticketing.js](file:///d:/OFFICE%20WORK/SKJ/Ticketing%20Module/ticketing-backend/scripts/simulate-ticketing.js) | Automated end-to-end smoke test (no hardcoded IDs) |
| `npm run simulate:all` | `scripts/simulate-ticketing.js --with-negative` | Same + `401`, `404`, `400` negative guardrail checks (22 checks) |
| `npm run simulate:interactive` | [interactive-ticketing.js](file:///d:/OFFICE%20WORK/SKJ/Ticketing%20Module/ticketing-backend/scripts/interactive-ticketing.js) | Menu-driven CLI using numbered lists for tasks, tickets, assignees, statuses, and actions |

---

## 7. Quick Q&A Cheat Sheet (For Code Reviews)

| Question | Answer |
| :--- | :--- |
| **Why is `task` locked with `LOCK.UPDATE` in `transition()`?** | To serialize concurrent edits inside the same task so parent roll-ups, cascading holds, and dependency checks stay ACID-consistent. |
| **How does `dryRun` avoid saving changes?** | It runs all validation and updates inside a real transaction, then throws `DryRunAbort`, causing Sequelize to roll back cleanly. |
| **Why is `Number(...)` used in `tickets.engine.ts` Maps?** | PostgreSQL `BIGINT` values come back as strings (`"130"`), whereas route params from `ParseIntPipe` are numbers (`130`). Normalizing prevents `Map.get()` misses. |
| **Why are `isBlocked`, `progress`, and `recheckRequired` not DB columns?** | They are derived in `buildTaskTree()` and `loadTaskTreeInTx()` on every read so they can never drift out of sync with actual ticket statuses. |
| **Why does `ResponseEnvelopeInterceptor` check `'data' in payload && 'meta' in payload`?** | So paginated endpoints aren't double-wrapped as `data.data`; instead `correlationId` and `timestamp` are merged into the existing `meta` object. |
| **What is the difference between `subject_id` and Jira's Issue Type?** | `subject_type`/`subject_id` identifies the host record the task belongs to (client, user, order). Issue Type / Blueprint corresponds to `template` (or goes in `metadata`). |
| **What is `direct-ticket`?** | A convenience endpoint (`POST /api/v1/direct-tickets`) supporting `x-api-key` that calls `createTask` with `subjectType: 'individual'` to create an ad-hoc task + root ticket. |
| **Why do all mutations share one `actionId` UUID?** | When a single `hold` or `complete` cascades across multiple tickets, every resulting `ticket_activity` row shares the same `actionId` so the UI/auditor can group them together. |
