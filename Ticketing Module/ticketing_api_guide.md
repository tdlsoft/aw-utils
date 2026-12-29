# Ticketing Backend — API Reference & How Each Endpoint Works

**Base URL:** `http://localhost:8000`  
**Auth:** All `/api/v1/*` endpoints require `Authorization: Bearer <JWT>` (containing `sub`, `tenantId`, `roles`, `permissions`).  
**Response Envelope:**
- **Success:** `{ "success": true, "data": ..., "meta": { "correlationId": "...", "timestamp": "..." } }`
- **Error:** `{ "success": false, "error": { "code": "...", "message": "...", "details": ... }, "meta": { ... } }`

---

## 1. Health Endpoints (`HealthController`)

### `GET /health/live` *(Public)*
- **Purpose:** Liveness probe confirming the NestJS process is running.
- **How It Works:** Returns `{ "status": "ok" }` immediately without touching the database.

### `GET /health/ready` *(Public)*
- **Purpose:** Readiness probe confirming PostgreSQL is reachable.
- **How It Works:** Executes `SELECT 1` via Sequelize. Returns `200 OK` (`{ "status": "ready", "db": "up" }`) or `503 Service Unavailable`.

---

## 2. Global Template Library (`TemplatesController` → `TemplatesService`)

### `GET /api/v1/template-library`
- **Permission:** Authenticated user
- **How It Works:** Calls `listLibraryTemplates(ctx)` in `template-library.engine.ts` to return all active master templates from `ticketing.template_library`.

### `GET /api/v1/template-library/:code`
- **Permission:** Authenticated user
- **How It Works:** Calls `getLibraryTemplate(ctx, code)` to fetch the global template header, its ordered `template_library_items`, and `template_library_dependency` rules. Returns `404 NOT_FOUND` if inactive or missing.

---

## 3. Tenant Templates (`TemplatesController` → `TemplatesService`)

### `POST /api/v1/templates/adopt`
- **Permission:** `template.tenant.manage`
- **Body:** `{ "libraryCode": "customer_onboarding_DT_customer_ing", "customCode?": "...", "customName?": "..." }`
- **How It Works:** Calls `adoptTemplate(ctx, body)` in `tenant-templates.engine.ts` inside a transaction:
  1. Reads the global template from `template_library`.
  2. Checks `tenant_task_templates` for duplicate `(tenant_id, code)`.
  3. Copies header → `tenant_task_templates`, items → `tenant_task_template_items`, and dependencies → `task_template_dependency` (leaving `template_library*` untouched).

### `POST /api/v1/templates`
- **Permission:** `template.tenant.manage`
- **Body:** `{ "code": "ON-DT", "name": "...", "items": [...], "dependencies?": [...] }`
- **How It Works:** Calls `createTemplate(ctx, body)` to create a custom tenant template (`template_library_id = NULL`). Validates that there is exactly one root item (`parentKey: null`), no duplicate `key`s, and no dependency cycles (`DEPENDENCY_CYCLE`).

### `GET /api/v1/templates`
- **Permission:** Authenticated user
- **How It Works:** Calls `listTemplates(ctx)` to return all `tenant_task_templates` owned by `ctx.tenantId`.

### `GET /api/v1/templates/:idOrCode`
- **Permission:** Authenticated user
- **How It Works:** Calls `getTemplate(ctx, idOrCode)` (accepts numeric `id` or string `code`) and returns the template, its `tenant_task_template_items`, and `task_template_dependency` rows.

---

## 4. Tasks (`TasksController` → `TasksService`)

### `POST /api/v1/tasks`
- **Permission:** `task.create.template` or `task.create.adhoc`
- **Body:**
  - *Template-based:* `{ "subjectType": "customer", "subjectId": "C-104", "templateCode": "ON-DT" }`
  - *Ad-hoc:* `{ "subjectType": "customer", "subjectId": "C-104", "title": "Ad-hoc Review" }`
- **How It Works:** Calls `createTask(ctx, body)` in `tasks.engine.ts` inside a transaction:
  1. Inserts 1 row into `ticketing.task`.
  2. **If template-based:** Checks for an existing active task for the same `(tenant_id, template, subject)` (`duplicateWarning`), orders `tenant_task_template_items` top-down (root → children) so `uq_ticket_root_per_task` is preserved, clones all items into `ticketing.ticket` (`status = 'new'`), clones `task_template_dependency` into `ticket_dependency`, and logs `'created'` in `ticket_activity`.
  3. **If ad-hoc:** Creates 1 root `ticket` (`auto_complete = false`) and logs `'created'` in `ticket_activity`.
  4. Returns `{ task, tree, duplicateWarning }`.

### `GET /api/v1/tasks`
- **Query Params:** `subjectType?`, `subjectId?`, `page?` (default `1`), `pageSize?` (default `20`, max `100`)
- **How It Works:** Calls `listTasks(ctx, query)` to return paginated `task` rows for `ctx.tenantId`.

### `GET /api/v1/tasks/:id`
- **How It Works:** Calls `getTask(ctx, id)` → `loadTaskTreeInTx()` + `buildTaskTree()` (`workflow-rules.ts`):
  1. Fetches all `ticket` rows for `task_id` in 1 query and `ticket_dependency` rows in 1 query.
  2. Computes `recheckRequired` for any started/completed dependent whose prerequisite was reopened.
  3. Assembles the nested tree in memory, propagates parent blockers downward (`isBlocked`, `blockedBy`), and computes leaf-only `progress`.

### `GET /api/v1/tasks/:taskId/history`
- **Query Params:** `type?` (`created | status_changed | field_changed | approval_decided | comment`)
- **How It Works:** Calls `getHistory(ctx, { taskId, type })` in `activity.engine.ts` to return chronological `ticket_activity` rows.

---

## 5. Tickets & Workflow Transitions (`TicketsController` → `TicketsService`)

### `POST /api/v1/tasks/:taskId/tickets`
- **Permission:** `ticket.add`
- **Body:** `{ "parentId": 1, "title": "...", "dependsOnIds?": [2] }`
- **How It Works:** Calls `addTicket(ctx, taskId, body)` under a `LOCK.UPDATE` task lock:
  - Refuses with `409 TEMPLATE_ITEMS_ONLY` if the task was created from a template.
  - Refuses if `parent` is `completed` or `pending_approval`.
  - If `parent` is `on_hold`, the new child starts `on_hold`.
  - Validates `dependsOnIds` are siblings and acyclic (`DEPENDENCY_CYCLE`), then logs `'created'` in `ticket_activity`.

### `PATCH /api/v1/tickets/:id`
- **Permission:** `ticket.transition`
- **Body:** `{ "title?": "...", "assigneeId?": 5, "dueAt?": "...", "metadata?": {}, "comment?": "..." }`
- **How It Works:** Calls `updateTicket(ctx, id, body)`. Refuses with `409 TICKET_COMPLETED` if the root task is `completed`; otherwise updates fields and logs `'field_changed'` in `ticket_activity`.

### `POST /api/v1/tickets/:id/transition`
- **Permission:** `ticket.transition`
- **Body:** `{ "action": "start | complete | hold | resume | reopen", "comment?": "...", "overrideApprovals?": false, "dryRun?": false }`
- **How It Works:** Calls `transition(ctx, id, body)` in `tickets.engine.ts` under a `LOCK.UPDATE` lock on the parent `task`:
  - **`start`:** Moves `new` → `in_progress` (refuses if `BLOCKED`); moves any `new` ancestors to `in_progress`.
  - **`complete`:** Checks `BLOCKED` and unapproved descendants (`APPROVAL_REQUIRED` unless `overrideApprovals: true` + `comment`). Cascades `completed` to unfinished descendants, moves `target` to `pending_approval` (creating `ticket_approval`) if `requires_approval = true`, or `completed` and rolls up parent auto-completion.
  - **`hold`:** Saves `status_before_hold` + `hold_source_id` and cascades `on_hold` to unfinished descendants.
  - **`resume`:** Refuses if an ancestor is `on_hold` (`HELD_BY_PARENT`); restores `target` and only descendants matching `hold_source_id`.
  - **`reopen`:** Requires `comment`; refuses if root task is `completed`, `BLOCKED`, or parent `on_hold`. Sets `auto_complete = false` and reopens completed/pending ancestors.
  - **`dryRun: true`:** Runs all checks and rolls back cleanly, returning `{ ticket, wouldCompleteTask }`.

### `GET /api/v1/tickets`
- **Query Params:** `assigneeId?`, `status?`, `dueBefore?`, `page?`, `pageSize?` (max `100`)
- **How It Works:** Calls `listTickets(ctx, query)` for cross-task worklists ("My Tickets").

### `POST /api/v1/tickets/:id/comments`
- **Body:** `{ "comment": "..." }`
- **How It Works:** Calls `addComment(ctx, id, body)` to append a `'comment'` row to `ticket_activity` (allowed even on completed tasks).

---

## 6. Approvals (`ApprovalsController` → `ApprovalsService`)

### `GET /api/v1/approvals/pending`
- **Permission:** `approval.decide`
- **Query Params:** `page?`, `pageSize?` (max `100`)
- **How It Works:** Calls `listPendingApprovals(ctx, query)` to return `pending` rows from `ticket_approval` matching `ctx.tenantId` and `ctx.actor.roles`.

### `POST /api/v1/approvals/:id/decide`
- **Permission:** `approval.decide`
- **Body:** `{ "decision": "approve | reject", "comment?": "..." }`
- **How It Works:** Calls `decideApproval(ctx, id, body)` under `LOCK.UPDATE`:
  - Verifies `ctx.actor.roles` includes `ticket.approver_role` (`403 FORBIDDEN` otherwise).
  - **`approve`:** Marks `ticket_approval` `'approved'`, completes `ticket`, logs `'approval_decided'`, and rolls up parent auto-completion in template-based tasks.
  - **`reject`:** Requires `comment`; marks `ticket_approval` `'rejected'`, returns `ticket` to `in_progress` with `auto_complete = false`, and logs `'approval_decided'`.

---

## 7. Reports (`ReportsController` → `ReportsService`)

All report endpoints require `reports.view` and query `ticketing.*` via Sequelize ORM:
- **`GET /api/v1/reports/task-summary`:** Per-template active/completed counts, average completion seconds, and P90 completion seconds (`NO_TEMPLATE` for ad-hoc tasks).
- **`GET /api/v1/reports/bottlenecks`:** Average active duration (`finished_at - started_at`) per template item.
- **`GET /api/v1/reports/approvals`:** Total requests, pending count, and average decision turnaround grouped by `approver_role`.
- **`GET /api/v1/reports/overdue`:** Paginated (`pageSize <= 100`) unfinished tickets where `due_at < now()`.
