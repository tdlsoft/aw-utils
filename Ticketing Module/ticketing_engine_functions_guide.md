# `@aw-utils/ticketing` (`ticketing-engine`) — Function Reference & How Each Function Works

**Package:** `@aw-utils/ticketing` (`ticketing-engine/src/index.ts`)  
**Context (`ctx`):** Every domain function accepts `ctx: { tenantId: number, actor: { id: number, roles: string[] } }` as its first argument.  
**Errors:** Business/validation failures throw `DomainError(code, message, details?)` with mapped HTTP status codes.

---

## 1. Initialization, Migrations & Seeding

### `initTicketing({ sequelize, schema? })` *(src/init.ts)*
- **Purpose:** Binds `@aw-utils/ticketing` to the host application's Sequelize connection pool.
- **How It Works:** Stores `sequelize` and `schema` (default `'ticketing'`), then calls `registerModels(sequelize, schema)` (`addOptions(model.prototype, { schema })` + `sequelize.addModels(...)`) for all 11 models.

### `runTicketingMigrations(sequelize, schema?)` *(src/migrations/migrator.ts)*
- **Purpose:** Creates/updates the `ticketing` schema safely on boot or deployment.
- **How It Works:** Acquires a PostgreSQL advisory lock (`pg_advisory_lock`), creates the schema if missing, runs forward-only Umzug SQL migrations (`001_initial_ticketing_schema`), and releases the lock.

### `seedTemplateLibrary(actorId?)` *(src/seeds/template-library.seed.ts)*
- **Purpose:** Idempotently seeds global master templates into `template_library*`.
- **How It Works:** Checks if `customer_onboarding_DT_customer_ing` exists; if not, inserts the template, 3 items (`root`, `pan_verification`, `kyc_signoff`), and 1 dependency inside a transaction.

### `getTicketingSequelize()`, `getTicketingSchema()`, `withTaskLock(taskId, tenantId, fn)` *(src/init.ts)*
- **Purpose:** Internal/host helpers to access the bound Sequelize instance, schema name, or execute a callback inside a transaction with a `LOCK.UPDATE` (`FOR UPDATE`) lock on `task`.

---

## 2. Global Template Library (`template-library.engine.ts`)

### `listLibraryTemplates(ctx)`
- **How It Works:** Queries `TemplateLibrary.findAll({ where: { isActive: true } })` ordered by `id ASC`.

### `getLibraryTemplate(ctx, code)`
- **How It Works:** Fetches the active `TemplateLibrary` by `code`, its `TemplateLibraryItem` rows ordered by `(sequence, id)`, and its `TemplateLibraryDependency` rows. Throws `NOT_FOUND` if missing.

---

## 3. Tenant Templates (`tenant-templates.engine.ts`)

### `adoptTemplate(ctx, { libraryCode, customCode?, customName? })`
- **How It Works:** Inside a transaction, loads the active `TemplateLibrary` record, verifies `(tenantId, targetCode)` does not already exist (`INVALID_TEMPLATE`), and clones the header → `TenantTaskTemplate`, items → `TenantTaskTemplateItem` (two-pass parent wiring), and dependencies → `TaskTemplateDependency`.

### `createTemplate(ctx, { code, name, items, dependencies? })`
- **How It Works:** Inside a transaction, validates non-empty fields, unique `(tenantId, code)`, exactly 1 root item (`parentKey == null`), and unique item `key`s. Inserts `TenantTaskTemplate` (`templateLibraryId: null`), `TenantTaskTemplateItem`s, validates each dependency via `assertNoDependencyCycle`, and inserts `TaskTemplateDependency` rows.

### `listTemplates(ctx)`
- **How It Works:** Returns all `TenantTaskTemplate` rows for `ctx.tenantId` ordered by `id ASC`.

### `getTemplate(ctx, idOrCode)`
- **How It Works:** Looks up `TenantTaskTemplate` by `id` (number) or `code` (string) scoped to `ctx.tenantId`, and returns `{ template, items, dependencies }`. Throws `NOT_FOUND` if missing.

---

## 4. Tasks (`tasks.engine.ts`)

### `createTask(ctx, { subjectType, subjectId, templateCode?, title?, assigneeId?, dueAt?, metadata? })`
- **How It Works:** Inside a transaction:
  1. **If `templateCode` is given:** Looks up `TenantTaskTemplate`, checks if an unfinished task already exists for `(tenantId, template, subjectType, subjectId)` (`duplicateWarning`), inserts 1 `Task`, orders `TenantTaskTemplateItem`s top-down (root → children) so `uq_ticket_root_per_task` is preserved, creates `Ticket` rows (`status: 'new'`), clones `TaskTemplateDependency` → `TicketDependency`, and logs `'created'` in `TicketActivity`.
  2. **If `title` is given (ad-hoc):** Inserts 1 `Task` (`tenantTaskTemplateId: null`) + 1 root `Ticket` (`autoComplete: false`) and logs `'created'`.
  3. Returns `{ task, tree, duplicateWarning }`.

### `getTask(ctx, taskId)` & `loadTaskTreeInTx(tenantId, taskId, transaction?)`
- **How It Works:** Fetches `Task`, all `Ticket` rows (`WHERE task_id = taskId`), and `TicketDependency` rows in flat queries; checks `TicketActivity` for reopened prerequisites to compute `recheckIds`; and calls `buildTaskTree(...)` to return `{ taskId, tenantId, ..., status, progress, root }`.

### `listTasks(ctx, { subjectType?, subjectId?, page?, pageSize? })`
- **How It Works:** Returns paginated `{ data, meta: { page, pageSize, total } }` from `Task.findAndCountAll` scoped to `ctx.tenantId` (`pageSize` clamped `1..100`).

---

## 5. Tickets & Workflow Engine (`tickets.engine.ts`)

### `transition(ctx, ticketId, { action, comment?, overrideApprovals?, dryRun? })`
- **How It Works:** Acquires `LOCK.UPDATE` on the parent `Task` row inside a transaction, loads all `Ticket`s + `TicketDependency` rows, refuses if root ticket is `'completed'` (`TICKET_COMPLETED`), and executes:
  - **`start`:** `new` → `in_progress` (refuses if `BLOCKED`), moves `new` ancestors to `in_progress`.
  - **`complete`:** Checks `BLOCKED` and unapproved descendants (`APPROVAL_REQUIRED` unless `overrideApprovals: true` + `comment`), cascades `completed` to descendants (clearing `statusBeforeHold`/`holdSourceId`), moves `target` to `pending_approval` (creating `TicketApproval`) if `requiresApproval`, or `completed` and rolls up parent auto-completion in template-based tasks.
  - **`hold`:** Saves `statusBeforeHold` + `holdSourceId` and cascades `on_hold` to unfinished descendants.
  - **`resume`:** Refuses if any ancestor is `on_hold` (`HELD_BY_PARENT`); restores `target` and descendants matching `holdSourceId`.
  - **`reopen`:** Requires `comment`; refuses if `BLOCKED` or parent `on_hold`; sets `autoComplete = false` and reopens completed/pending ancestors (cancelling pending approvals).
  - **`dryRun: true`:** Rolls back via `DryRunAbort` and returns `{ ticket, wouldCompleteTask }`.

### `addTicket(ctx, taskId, { parentId, title, sequence?, requiresApproval?, approverRole?, assigneeId?, dueAt?, metadata?, dependsOnIds? })`
- **How It Works:** Under `LOCK.UPDATE` on `Task`, refuses template-based tasks (`TEMPLATE_ITEMS_ONLY`), validates `parent` is unfinished and not `pending_approval`, inherits `on_hold` if `parent` is `on_hold`, validates sibling `dependsOnIds` with `assertNoDependencyCycle`, creates `Ticket`, and logs `'created'` in `TicketActivity`.

### `updateTicket(ctx, ticketId, { title?, assigneeId?, dueAt?, metadata?, comment? })`
- **How It Works:** Refuses if root ticket is `'completed'` (`TICKET_COMPLETED`); updates fields inside a transaction and logs `'field_changed'` in `TicketActivity`.

### `listTickets(ctx, { assigneeId?, status?, dueBefore?, page?, pageSize? })`
- **How It Works:** Queries `Ticket.findAndCountAll` scoped to `ctx.tenantId` ordered by `(dueAt ASC, id DESC)` with pagination (`1..100`).

---

## 6. Approvals (`approvals.engine.ts`)

### `listPendingApprovals(ctx, { page?, pageSize? })`
- **How It Works:** Fetches `TicketApproval` rows where `state = 'pending'`, joins in-memory with `Ticket` rows for `ctx.tenantId`, filters by `ctx.actor.roles` matching `ticket.approverRole`, and returns paginated `{ data, meta }`.

### `decideApproval(ctx, approvalId, { decision, comment? })`
- **How It Works:** Verifies `state = 'pending'`, `approverRole` match (`FORBIDDEN`), and mandatory `comment` on `'reject'`. Under `LOCK.UPDATE` on `Task`:
  - **`approve`:** Updates `TicketApproval` to `'approved'`, completes `Ticket`, logs `'approval_decided'`, and rolls up parent auto-completion in template-based tasks.
  - **`reject`:** Updates `TicketApproval` to `'rejected'`, returns `Ticket` to `'in_progress'` with `autoComplete: false`, and logs `'approval_decided'`.

---

## 7. Activity & Comments (`activity.engine.ts`)

### `addComment(ctx, ticketId, { comment })`
- **How It Works:** Validates non-empty `comment` and `Ticket` existence in `ctx.tenantId`, then inserts a `'comment'` row into `TicketActivity` (allowed even on completed tasks).

### `getHistory(ctx, { taskId?, ticketId?, type? })`
- **How It Works:** Queries `TicketActivity.findAll` scoped to `ctx.tenantId` ordered by `id ASC`.

### `recordActivity(params)` *(Internal helper)*
- **How It Works:** Inserts a `TicketActivity` row (`created`, `status_changed`, `field_changed`, `approval_decided`, or `comment`) inside the caller's transaction.

---

## 8. Reports (`reports.engine.ts`)

All report functions use **Sequelize ORM** (`findAll`) scoped to `ctx.tenantId`:
- **`taskSummary(ctx)`:** Aggregates active/completed counts, average completion seconds, and P90 completion seconds per template (`NO_TEMPLATE` for ad-hoc).
- **`bottlenecks(ctx)`:** Aggregates average active duration (`finishedAt - startedAt`) per `TenantTaskTemplateItem`.
- **`approvals(ctx)`:** Aggregates total requests, pending count, and average decision seconds grouped by `approverRole`.
- **`overdue(ctx, { page?, pageSize? })`:** Returns paginated non-completed `Ticket` rows where `dueAt < now()`.

---

## 9. Pure Workflow Helpers (`workflow-rules.ts`)

### `assertNoDependencyCycle(edges, itemId, dependsOnId)`
- **How It Works:** Runs BFS from `dependsOnId` over existing `edges`; throws `DEPENDENCY_CYCLE` if `itemId === dependsOnId` or `itemId` is reachable.

### `buildTaskTree(meta, flatTickets, edges, recheckIds?)`
- **How It Works:** Assembles the nested `TicketNode` tree in one pass via `parentId`, propagates ancestor blockers top-down (`isBlocked`, `blockedBy`), marks `recheckRequired`, and computes leaf-only `progress`.
