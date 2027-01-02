# Ticketing Module Application — Functional Requirements, Domain Model & Business Rules

**Document Title:** Ticketing Module Application — Domain Specification & Business Requirements  
**Companion Architecture:** `ticketing_architecture.md` (System Architecture & Engineering Blueprint)  
**Version:** 1.0  
**Date:** 21 December 2026

---

## 1. Executive Summary & Domain Scope

The **Ticketing Module Application** provides structured work management for multi-tenant business workflows. It organizes work into **Tasks** (work containers linked to a host subject such as a client, engagement, or matter) and nested **Tickets** (hierarchical checklists, subtasks, and steps), governed by configurable **Templates**, **Dependencies**, **Approvals**, and an **Immutable Activity Timeline**.

### Core Capabilities

1. **Two-Tier Templates:** Global master templates (`template_library*`) accelerate tenant onboarding, while tenant templates (`tenant_task_templates*`) allow full per-tenant customization.
2. **Template-Based & Ad-Hoc Tasks:** Tasks can be instantiated from a tenant template (strictly locked to template items for reporting comparability) or created ad-hoc with flexible item addition.
3. **Hierarchical Workflow Engine:** Enforces status transitions (`new`, `in_progress`, `pending_approval`, `on_hold`, `completed`), dependency blocking, cascading holds/resumes, and automatic parent roll-up completion.
4. **Approval Gates & Overrides:** Supports role-based sign-off (`ticket_approval`) and audited manager overrides.
5. **Operational Reporting:** Tracks task completion times, per-step bottlenecks, approval turnaround, and overdue items.

---

## 2. Actors & Role-Based Access Control (RBAC) Matrix

| Role                   | Template Library (Global) | Tenant Templates |  Create Task   |  Execute / Transition Tickets  |        Approve / Reject        | Override Approval  |   Reopen Ticket   | View Reports |
| :--------------------- | :-----------------------: | :--------------: | :------------: | :----------------------------: | :----------------------------: | :----------------: | :---------------: | :----------: |
| **Platform Admin**     |         Full CRUD         |       Read       |       —        |               —                |               —                |         —          |         —         |   Platform   |
| **Tenant Admin**       |        Read / Copy        |    Full CRUD     |      Yes       |              Yes               |     Yes (if role matches)      |        Yes         |        Yes        |  All Tenant  |
| **Manager / Approver** |           Read            |       Read       |      Yes       |              Yes               | Yes (matching `approver_role`) | Yes (if permitted) |        Yes        | Dept / Team  |
| **Staff / Assignee**   |           Read            |       Read       | Yes (template) |     Assigned / Team items      |               No               |         No         | Yes (active task) |  Own / Team  |
| **Viewer / Auditor**   |           Read            |       Read       |       No       | No (Comment only if permitted) |               No               |         No         |        No         |  Read-only   |

---

## 3. Data Dictionary & Entity Specifications

### 3.1 Global Master Template Tables

1. **`template_library`** — Global seeded master templates shared across all tenants.
   - `id` (`bigint`, PK, IDENTITY), `code` (`text`, NOT NULL UNIQUE, e.g., `ON-DT`), `name` (`text`, NOT NULL), `is_active` (`boolean`, NOT NULL DEFAULT `true`), `created_by` (`bigint`, NOT NULL), `updated_by` (`bigint`, NULL), `created_at` (`timestamptz`), `updated_at` (`timestamptz`).
2. **`template_library_items`** — Nested checklist items under a global template.
   - `id` (`bigint`, PK, IDENTITY), `template_library_id` (`bigint`, NOT NULL FK → `template_library.id`), `parent_id` (`bigint`, NULL FK → `template_library_items.id`, `CHECK (parent_id IS NULL OR parent_id <> id)`), `key` (`text`, NOT NULL, `UNIQUE(template_library_id, key)`), `title` (`text`, NOT NULL), `sequence` (`integer`, NOT NULL DEFAULT `0`), `requires_approval` (`boolean`, NOT NULL DEFAULT `false`), `approver_role` (`text`, NULL), `created_by`, `updated_by`, `created_at`, `updated_at`.
3. **`template_library_dependency`** — Global blocking prerequisites between `template_library_items`.
   - `item_id` (`bigint`, PK, NOT NULL FK → `template_library_items.id`), `depends_on_id` (`bigint`, PK, NOT NULL FK → `template_library_items.id`, `CHECK (item_id <> depends_on_id)`).

### 3.2 Tenant Template Tables

4. **`tenant_task_templates`** — Tenant-owned template headers (copied from `template_library` or created custom).
   - `id` (`bigint`, PK, IDENTITY), `tenant_id` (`bigint`, NOT NULL), `template_library_id` (`bigint`, NULL FK → `template_library.id`), `code` (`text`, NOT NULL, `UNIQUE(tenant_id, code)`), `name` (`text`, NOT NULL), `created_by`, `updated_by`, `created_at`, `updated_at`.
5. **`tenant_task_template_items`** — Tenant-customizable nested checklist items.
   - `id` (`bigint`, PK, IDENTITY), `tenant_task_template_id` (`bigint`, NOT NULL FK → `tenant_task_templates.id`), `template_library_item_id` (`bigint`, NULL FK → `template_library_items.id`), `parent_id` (`bigint`, NULL FK → `tenant_task_template_items.id`, `CHECK (parent_id IS NULL OR parent_id <> id)`), `key` (`text`, NOT NULL, `UNIQUE(tenant_task_template_id, key)`), `title` (`text`, NOT NULL), `sequence` (`integer`, NOT NULL DEFAULT `0`), `requires_approval` (`boolean`, NOT NULL DEFAULT `false`), `approver_role` (`text`, NULL), `created_by`, `updated_by`, `created_at`, `updated_at`.
6. **`task_template_dependency`** — Tenant-level blocking prerequisites between `tenant_task_template_items`.
   - `item_id` (`bigint`, PK, NOT NULL FK → `tenant_task_template_items.id`), `depends_on_id` (`bigint`, PK, NOT NULL FK → `tenant_task_template_items.id`, `CHECK (item_id <> depends_on_id)`).

### 3.3 Runtime & Activity Tables

7. **`task`** — Live work container linked to a host subject (`subject_type`, `subject_id`).
   - `id` (`bigint`, PK, IDENTITY), `tenant_id` (`bigint`, NOT NULL), `tenant_task_template_id` (`bigint`, NULL FK → `tenant_task_templates.id`), `subject_type` (`text`, NOT NULL), `subject_id` (`text`, NOT NULL), `created_by`, `updated_by`, `created_at`, `updated_at`.
8. **`ticket`** — Live hierarchical work item at any depth. The root row (`parent_id IS NULL`) represents the task itself and holds the task's overall status.
   - `id` (`bigint`, PK, IDENTITY), `tenant_id` (`bigint`, NOT NULL), `task_id` (`bigint`, NOT NULL FK → `task.id`), `tenant_task_template_item_id` (`bigint`, NULL FK → `tenant_task_template_items.id`), `parent_id` (`bigint`, NULL FK → `ticket.id`, `CHECK (parent_id IS NULL OR parent_id <> id)`), `title` (`text`, NOT NULL), `sequence` (`integer`, NOT NULL DEFAULT `0`), `status` (`text`, NOT NULL DEFAULT `'new'`, `CHECK IN ('new','in_progress','pending_approval','on_hold','completed')`), `requires_approval` (`boolean`, NOT NULL DEFAULT `false`), `approver_role` (`text`, NULL), `assignee_id` (`bigint`, NULL), `due_at` (`timestamptz`, NULL), `metadata` (`jsonb`, NOT NULL DEFAULT `'{}'`), `status_before_hold` (`text`, NULL, `CHECK IN ('new','in_progress','pending_approval')`), `hold_source_id` (`bigint`, NULL FK → `ticket.id`), `auto_complete` (`boolean`, NOT NULL DEFAULT `true`), `started_at` (`timestamptz`, NULL), `finished_at` (`timestamptz`, NULL), `created_by`, `updated_by`, `created_at`, `updated_at`.
9. **`ticket_dependency`** — Live blocking prerequisites within the same `task_id`.
   - `item_id` (`bigint`, PK, NOT NULL FK → `ticket.id`), `depends_on_id` (`bigint`, PK, NOT NULL FK → `ticket.id`, `CHECK (item_id <> depends_on_id)`).
10. **`ticket_approval`** — Approval requests and decisions for approval-gated tickets.
    - `id` (`bigint`, PK, IDENTITY), `item_id` (`bigint`, NOT NULL FK → `ticket.id`), `state` (`text`, NOT NULL DEFAULT `'pending'`, `CHECK IN ('pending','approved','rejected','overridden','cancelled')`), `requested_by` (`bigint`, NOT NULL), `requested_at` (`timestamptz`), `decided_by` (`bigint`, NULL), `decided_at` (`timestamptz`, NULL), `updated_by` (`bigint`, NULL), `updated_at` (`timestamptz`), `comment` (`text`, NULL).
11. **`ticket_activity`** — Append-only timeline of all mutations and comments.
    - `id` (`bigint`, PK, IDENTITY), `tenant_id` (`bigint`, NOT NULL), `task_id` (`bigint`, NOT NULL FK → `task.id`), `ticket_id` (`bigint`, NOT NULL FK → `ticket.id`), `type` (`text`, NOT NULL, `CHECK IN ('created','status_changed','field_changed','approval_decided','comment')`), `changes` (`jsonb`, NULL), `comment` (`text`, NULL, `CHECK (type <> 'comment' OR comment IS NOT NULL)`), `cause` (`text`, NOT NULL DEFAULT `'direct'`, `CHECK IN ('direct','cascade','rollup')`), `action_id` (`uuid`, NOT NULL), `actor_id` (`bigint`, NOT NULL), `created_at` (`timestamptz`).

---

## 4. Functional Workflows & State Machine

### 4.1 Template Adoption & Customization

1. **Onboarding from Global Library:** A Tenant Admin selects a template from `template_library` and copies it into `tenant_task_templates`, cloning its `template_library_items` (with `template_library_item_id` links) and `template_library_dependency` edges.
2. **Custom Tenant Templates:** A Tenant Admin may also create a `tenant_task_templates` record from scratch (`template_library_id = NULL`).
3. **Isolation:** Editing a tenant template never alters `template_library*` and never mutates already-created `task` / `ticket` instances.

### 4.2 Task Instantiation

- **From a Template (`templateCode`):** Creates 1 `task` row, clones all `tenant_task_template_items` into `ticket` rows (preserving hierarchy via `parent_id` and setting all initial statuses to `new`), and clones `task_template_dependency` into `ticket_dependency`.
- **Ad-Hoc (`title` without template):** Creates 1 `task` row (`tenant_task_template_id = NULL`) and 1 root `ticket` row (`parent_id = NULL`).
- **Duplicate Warning:** If an active task already exists for the same `(tenant_id, subject_type, subject_id, tenant_task_template_id)`, the system surfaces a non-blocking warning metadata flag (unless explicitly suppressed).

### 4.3 Ticket Status State Machine

Valid statuses: `new`, `in_progress`, `pending_approval`, `on_hold`, `completed`.

| Action     | Allowed From                             | Target Status                     | Key Behavior                                                                                                                                                      |
| :--------- | :--------------------------------------- | :-------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start`    | `new`                                    | `in_progress`                     | Sets `started_at`. Moves any `new` ancestor parents to `in_progress`. Fails if blocked.                                                                           |
| `complete` | `new`, `in_progress`                     | `completed` or `pending_approval` | Moves to `pending_approval` if `requires_approval = true`; otherwise `completed` (sets `finished_at`). Cascades completion to unfinished descendants.             |
| `hold`     | `new`, `in_progress`, `pending_approval` | `on_hold`                         | Saves `status_before_hold` and `hold_source_id`. Cascades to all unfinished descendants not already on hold.                                                      |
| `resume`   | `on_hold`                                | `status_before_hold`              | Fails if any parent is `on_hold`. Resumes only descendants matching the same `hold_source_id`.                                                                    |
| `reopen`   | `completed`                              | `in_progress`                     | Allowed only while root task is active. Requires `comment`. Sets `auto_complete = false` on reopened item and moves completed/pending ancestors to `in_progress`. |

### 4.4 Parent Roll-Up, Approvals & Ad-Hoc Items

- **Parent Auto-Completion:** In template-based tasks, when all children of a parent with `auto_complete = true` reach `completed`, the parent automatically transitions to `completed` (or `pending_approval` if it requires approval).
- **Approvals:** Completing an approval-gated ticket creates a `pending` row in `ticket_approval`. Only an authorized `approver_role` can `approve` (completes ticket) or `reject` (returns to `in_progress`, requires comment, sets `auto_complete = false`). Users with override permission may bypass via `overrideApprovals: true` with a mandatory reason (`state = 'overridden'`).
- **Adding Items Manually:** Allowed **only** on ad-hoc tasks (`tenant_task_template_id IS NULL`) under any unfinished ticket not in `pending_approval`. Refused with `TEMPLATE_ITEMS_ONLY` on template-based tasks.

---

## 5. Engine Functions (`@aw-utils/ticketing-engine`) & REST API Contracts

### 5.1 Exported Library Functions (`@aw-utils/ticketing-engine`)
The host backend (`ticketing-backend`) imports these functions from `@aw-utils/ticketing-engine`. Every domain function takes `ctx: { tenantId, actor: { id, roles } }` as its first argument:

| Group | Exported Function | Purpose |
| :--- | :--- | :--- |
| **Init & Setup** | `initTicketing({ sequelize, schema })`, `runTicketingMigrations(sequelize, schema)`, `createLibraryTemplate(input, actorId?)`, `createLibraryTemplates(inputs, actorId?)` | Binds the host Sequelize connection, runs Umzug migrations, and seeds global `template_library*` |
| **Templates** | `listLibraryTemplates(ctx)`, `getLibraryTemplate(ctx, code)` | List or fetch active global master templates from `template_library` |
| | `adoptTemplate(ctx, { libraryCode, customCode?, customName? })` | Copy a global template (+ items & dependencies) into `tenant_task_templates` |
| | `createTemplate(ctx, input)` | Create a custom tenant template (`template_library_id = NULL`) with items & dependencies |
| | `listTemplates(ctx)`, `getTemplate(ctx, idOrCode)` | Read tenant templates and nested item trees |
| **Tasks** | `createTask(ctx, { subjectType, subjectId, templateCode \| title, ... })` | Create a template-based task (cloning items/deps) or an ad-hoc task (1 root ticket) |
| | `getTask(ctx, taskId)` | Return full single-pass nested tree with blockers, `recheck` flags, and leaf progress |
| | `listTasks(ctx, filters)` | Filter tasks by `subjectType`, `subjectId`, `status`, or `templateCode` |
| **Tickets** | `transition(ctx, ticketId, { action, comment?, overrideApprovals?, dryRun? })` | Execute `start`, `complete`, `hold`, `resume`, or `reopen` atomically |
| | `addTicket(ctx, taskId, input)` | Add a child ticket to an ad-hoc task (refused on template-based tasks) |
| | `updateTicket(ctx, ticketId, patch)` | Update `title`, `assigneeId`, `dueAt`, `metadata` (+ optional comment) |
| | `listTickets(ctx, filters)` | Query cross-task ticket lists (e.g., "My Tickets") |
| **Approvals** | `decideApproval(ctx, approvalId, { decision, comment? })` | Approve or reject a pending approval (comment required on reject) |
| | `listPendingApprovals(ctx, filters)` | Fetch approval inbox for the actor's roles |
| **History** | `addComment(ctx, ticketId, { comment })`, `getHistory(ctx, query)` | Append a comment or read `ticket_activity` by task, ticket, or subtree |
| **Reports** | `taskSummary(ctx, filters)`, `bottlenecks(ctx, filters)`, `approvals(ctx, filters)`, `overdue(ctx, filters)` | Query operational reporting views |

### 5.2 REST API Endpoints Matrix (`ticketing-backend`)

| Group                  | Method & Path                                        | Purpose                                                                         |
| :--------------------- | :--------------------------------------------------- | :------------------------------------------------------------------------------ |
| **Global Templates**   | `GET /api/v1/template-library`, `GET /api/v1/template-library/:code` | List or fetch active global master templates                  |
| **Tenant Templates**   | `POST /api/v1/templates/adopt`                       | Copy a global `template_library` entry into `tenant_task_templates`             |
|                        | `POST /api/v1/templates`                             | Create a custom tenant template                                                 |
|                        | `GET /api/v1/templates`, `GET /api/v1/templates/:idOrCode` | List or fetch full tenant template tree                                   |
| **Tasks**              | `POST /api/v1/tasks`                                 | Create a task from `templateCode` or ad-hoc `title`                             |
|                        | `GET /api/v1/tasks`                                  | Filter tasks by `subjectType`, `subjectId`, `status`, `templateCode`            |
|                        | `GET /api/v1/tasks/:id`                              | Fetch full task tree with blockers, recheck warnings, and progress              |
| **Tickets**            | `POST /api/v1/tasks/:taskId/tickets`                 | Add a child ticket (ad-hoc tasks only)                                          |
|                        | `PATCH /api/v1/tickets/:id`                          | Update `title`, `assigneeId`, `dueAt`, `metadata` (+ optional comment)          |
|                        | `POST /api/v1/tickets/:id/transition`                | Execute `start`, `complete`, `hold`, `resume`, or `reopen` (`dryRun` supported) |
|                        | `GET /api/v1/tickets`                                | Query "My Tickets" across tasks (`assigneeId`, `status`, `dueBefore`)           |
| **Approvals**          | `GET /api/v1/approvals/pending`                      | List pending approvals for current user's roles                                 |
|                        | `POST /api/v1/approvals/:id/decide`                  | Submit `approve` or `reject` (comment required on reject)                       |
| **History & Comments** | `POST /api/v1/tickets/:id/comments`                  | Append a comment to `ticket_activity`                                           |
|                        | `GET /api/v1/tasks/:taskId/history`                  | Fetch timeline by task, ticket, or subtree (filterable by `type`)               |
| **Reports**            | `GET /api/v1/reports/task-summary`                   | Active/completed counts, avg & P90 completion time per template                 |
|                        | `GET /api/v1/reports/bottlenecks`                    | Average time per template item by status                                        |
|                        | `GET /api/v1/reports/approvals`                      | Approval volume and decision turnaround by `approver_role`                      |
|                        | `GET /api/v1/reports/overdue`                        | Unfinished tickets past `due_at`                                                |

---

## 6. Formal Business Rules Catalog (`BR-001` to `BR-018`)

- **BR-001 (Single Root Ticket):** Every `task` must have exactly one root `ticket` (`parent_id IS NULL`), whose status equals the task's overall status.
- **BR-002 (Same-Task Dependencies):** Both `item_id` and `depends_on_id` in `ticket_dependency` must belong to the same `task_id` and `item_id <> depends_on_id`.
- **BR-003 (Acyclic Graph):** Dependency graphs (`template_library_dependency`, `task_template_dependency`, `ticket_dependency`) must form a DAG; cycles are rejected (`DEPENDENCY_CYCLE`).
- **BR-004 (Dependency Blocking):** A ticket is blocked if any prerequisite in `ticket_dependency`—on itself or any ancestor—is not `completed`. Blocked tickets cannot `start`, `complete`, or `reopen` (`BLOCKED`).
- **BR-005 (Sequence Advisory Only):** `sequence` defines UI display order only and never blocks execution unless an explicit dependency edge exists.
- **BR-006 (All-or-Nothing Transactions):** Every transition and its cascaded/rolled-up side effects commit together or roll back together.
- **BR-007 (Downward Hold & Selective Resume):** `hold` cascades to all unfinished descendants not already on hold, stamping `hold_source_id`. `resume` is refused if any ancestor is `on_hold` (`HELD_BY_PARENT`) and resumes only descendants matching that `hold_source_id`.
- **BR-008 (Approval Gate Enforcement):** Completing a ticket with `requires_approval = true` transitions it to `pending_approval` and creates one `pending` `ticket_approval` row.
- **BR-009 (Single Pending Approval):** At most one `pending` approval row may exist per `ticket` at any time.
- **BR-010 (No Silent Approval Bypass):** Completing a parent is refused (`APPROVAL_REQUIRED`, listing blocking items) if any unfinished descendant requires approval, unless `overrideApprovals: true` is supplied by an authorized user with a mandatory comment.
- **BR-011 (Rejection & Reopen Auto-Complete Guard):** Rejecting a parent approval or directly reopening a parent sets `auto_complete = false` on that parent so already-completed children do not immediately re-complete it.
- **BR-012 (Reopen Scope & Recheck Flag):** Reopening requires an active root task and a mandatory comment. Descendants stay `completed`; downstream started/completed dependents keep their status and surface a `recheck` warning until the reopened item completes again.
- **BR-013 (Terminal Task Permanence):** Once a task's root ticket reaches `completed`, the task is permanently read-only (except adding comments) and can never be reopened (`TICKET_COMPLETED`).
- **BR-014 (Dry-Run Safety):** Calling `transition` with `dryRun: true` persists zero changes and returns whether the action would complete the root task.
- **BR-015 (Template Item Lock):** Adding manual tickets via `addTicket` is prohibited on template-based tasks (`TEMPLATE_ITEMS_ONLY`).
- **BR-016 (Ad-Hoc Parent Rules):** On ad-hoc tasks, manual child tickets may only be added under unfinished parents not in `pending_approval`; if the parent is `on_hold`, the new child starts `on_hold`.
- **BR-017 (Correlated Activity Logging):** Every user action generates one `action_id` UUID shared across all `ticket_activity` rows (`direct`, `cascade`, `rollup`) produced by that action.
- **BR-018 (Leaf-Only Progress):** Task completion percentage counts only leaf tickets (tickets with no children) so parent roll-up items are never double-counted.

---

## 7. Operational Reporting & Dashboard Metrics

1. **`taskSummary`:** Groups by `tenant_task_templates` (with ad-hoc tasks grouped under `"No template"`), reporting active count, completed count, average completion duration, and 90th-percentile (P90) completion time.
2. **`bottlenecks`:** Aggregates `ticket_activity` (`created` and `status_changed` timestamps) per `tenant_task_template_items` across tasks to show average time spent in each status. Ad-hoc tasks are excluded.
3. **`approvals`:** Reports total approval requests, approved/rejected/overridden counts, and average decision turnaround grouped by `approver_role`.
4. **`overdue`:** Lists all non-completed tickets where `due_at < now()`, filterable by tenant, assignee, and task.
5. **Scaling Strategy:** Implement initially via PostgreSQL SQL views; introduce materialized views or a read replica when reporting volume requires it.

---

## 8. Assumptions & Open Decisions

- **Template Immutability:** Tenant templates are not edited after creation; active tasks always reflect the snapshot at creation time.
- **No Separate `cancelled` Status:** Mistaken or cancelled tickets/tasks are transitioned to `completed` with an explanatory comment (including in reporting metrics).
- **Host Permissions Integration:** Fine-grained host-specific permission rules (e.g., restricting who may create ad-hoc tasks or override approvals) are supplied by the host RBAC claims.
