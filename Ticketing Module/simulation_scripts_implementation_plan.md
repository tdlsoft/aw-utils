# Ticketing Simulation Scripts — Implementation Plan

This document defines the implementation plan for a foolproof, repeatable end-to-end API simulation suite for **`ticketing-backend` (`ticketing-service`)**, designed for QA and testing team handoff.

---

## 1. Objective & Scope

Provide a self-contained simulation script suite that runs against a live `ticketing-backend` server (default `http://localhost:8000`) and validates the core ticketing lifecycle **without hardcoded database IDs** (every step captures IDs dynamically from the previous response):

| Covered Function | Primary Endpoint(s) |
| :--- | :--- |
| **Health & Readiness** | `GET /health/ready` |
| **Create a Ticket** | `POST /api/v1/direct-tickets` (ad-hoc/intake root ticket)<br>`POST /api/v1/tasks/:taskId/tickets` (child/sub-ticket) |
| **Update a Ticket** | `PATCH /api/v1/tickets/:id` (`title`, `dueAt`, `metadata`, `comment`) |
| **Assign a User** | `PATCH /api/v1/tickets/:id` (`assigneeId`) |
| **Ticket & Task Lists** | `GET /api/v1/tickets` (pagination + filters: `assigneeId`, `status`, `dueBefore`)<br>`GET /api/v1/tasks` & `GET /api/v1/tasks/:id` |
| **Create & Update Transitions** | `POST /api/v1/tickets/:id/transition` (`start`, `hold`, `resume`, `complete`, `reopen`, `dryRun`) |
| **Events, Comments & History** | `POST /api/v1/tickets/:id/comments`<br>`GET /api/v1/tasks/:taskId/history` (optional `?type=` filter) |

---

## 2. Authentication & Permissions

Verified against `JwtAuthGuard` and `PermissionsGuard` in `ticketing-backend`:

| Method | Header | Requirements |
| :--- | :--- | :--- |
| **Service API Key** (recommended for server-to-server simulation) | `x-api-key: <key>` | Must match an entry in `.env` `SERVICE_API_KEYS` (`key:tenantId:ORGANIZATION\|INDIVIDUAL`). Grants `TENANT_ADMIN` role automatically. |
| **Bearer JWT** (simulates portal users) | `Authorization: Bearer <token>` | Signed with `.env` `JWT_SECRET`. Payload: `{ sub, tenantId, roles, permissions }`. Required permissions for non-admin roles: `ticket.add`, `ticket.transition`, `task.create.template` or `task.create.adhoc`. |

> **Recommendation:** Default to generating a short-lived JWT from `JWT_SECRET` (or using `SERVICE_API_KEYS` if `SIM_API_KEY` is provided in `.env`). Support both `ORGANIZATION` and `INDIVIDUAL` scopes via a flag or environment variable.

---

## 3. Target File Structure

```text
ticketing-backend/
├── scripts/
│   └── simulate-ticketing.js       # Main standalone runner (Node 20+ native fetch)
├── package.json                    # Add "simulate": "node scripts/simulate-ticketing.js"
└── README.md                       # Already documents how to run npm run simulate
```

*Zero new dependencies required:* Node.js 22+ includes native `fetch`, and `jsonwebtoken` is already listed in `ticketing-backend/package.json`.

*(Optional split if the suite grows later:)* `scripts/simulation/client.js` (HTTP wrapper + assertions), `scripts/simulation/scenarios.js` (test scenarios), and `scripts/simulate-ticketing.js` (CLI entry point).

---

## 4. Configuration (Environment Variables / CLI Flags)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `BASE_URL` | `http://localhost:8000` | Target `ticketing-backend` base URL |
| `SIM_TENANT_ID` | `1` | Tenant ID used in JWT claims |
| `SIM_ACTOR_ID` | `101` | Actor user ID (`sub`) executing actions |
| `SIM_ASSIGNEE_ID` | `202` | User ID assigned to tickets |
| `SIM_API_KEY` | *(empty)* | Optional `x-api-key` instead of Bearer JWT |
| `SIM_REPORT_PATH` | *(empty)* | Optional path to write a JSON run report |
| `JWT_SECRET` | Read from `.env` | Used to sign test JWT when `SIM_API_KEY` is not set |

Each run generates a unique `runId` (e.g., `sim-<timestamp>`) prefixed to titles and `requesterId` so **rerunning the script never collides with previous data**.

---

## 5. Step-by-Step Simulation Phases

### Phase 0: Pre-Flight Check
- **Call:** `GET /health/ready`
- **Assertions:**
  - HTTP `200`
  - Database ping succeeds (fails fast with a clear error message if PostgreSQL or migrations are not ready).

### Phase 1: Create Tickets (Dynamic ID Capture)
1. **Create Intake / Root Ticket**
   - **Call:** `POST /api/v1/direct-tickets`
   - **Payload:**
     ```json
     {
       "requesterId": "sim-req-<runId>",
       "title": "[SIM <runId>] Root Intake Ticket",
       "metadata": { "source": "simulation", "runId": "<runId>" }
     }
     ```
   - **Capture:** `taskId` and `rootTicketId` from response.
   - **Assertions:** HTTP `201` (or `200`), IDs are positive integers.

2. **Create Child / Sub-Ticket**
   - **Call:** `POST /api/v1/tasks/:taskId/tickets`
   - **Payload:**
     ```json
     {
       "parentId": "<rootTicketId>",
       "title": "[SIM <runId>] Child Investigation Ticket",
       "sequence": 1,
       "requiresApproval": false,
       "assigneeId": null,
       "metadata": { "step": "child-creation", "runId": "<runId>" }
     }
     ```
   - **Capture:** `childTicketId` from response.
   - **Assertions:** HTTP `201`, response links `childTicketId` under `taskId` and `parentId`.

### Phase 2: Update Ticket & Assign User
1. **Update Ticket Metadata & Due Date**
   - **Call:** `PATCH /api/v1/tickets/:childTicketId`
   - **Payload:**
     ```json
     {
       "title": "[SIM <runId>] Child Investigation Ticket (Updated)",
       "dueAt": "<ISO date +3 days>",
       "metadata": { "priority": "high", "updatedBySim": true },
       "comment": "Updated title, due date, and priority metadata"
     }
     ```
   - **Assertions:** HTTP `200`, updated `title`, `dueAt`, and `metadata` match the payload.

2. **Assign User to Ticket**
   - **Call:** `PATCH /api/v1/tickets/:childTicketId`
   - **Payload:**
     ```json
     {
       "assigneeId": "<SIM_ASSIGNEE_ID>",
       "comment": "Assigned to QA engineer for execution"
     }
     ```
   - **Assertions:** HTTP `200`, `assigneeId` equals `SIM_ASSIGNEE_ID`.

### Phase 3: Ticket & Task Lists (Pagination & Filtering)
1. **List All Tickets (Paginated)**
   - **Call:** `GET /api/v1/tickets?page=1&pageSize=20`
   - **Assertions:** HTTP `200`, response includes pagination metadata and list array.
2. **Filter Tickets by Assignee & Status**
   - **Call:** `GET /api/v1/tickets?assigneeId=<SIM_ASSIGNEE_ID>&status=new&page=1&pageSize=20`
   - **Assertions:** HTTP `200`, returned items contain `childTicketId`.
3. **List Tasks & Inspect Task Tree**
   - **Call:** `GET /api/v1/tasks?page=1&pageSize=20`
   - **Call:** `GET /api/v1/tasks/:taskId`
   - **Assertions:** HTTP `200`, task tree contains both `rootTicketId` and `childTicketId`.

### Phase 4: Ticket Status Transitions (Create & Update Lifecycle)
Run against `childTicketId` in strict sequence:

| Step | Action | Payload | Expected Outcome |
| :--- | :--- | :--- | :--- |
| 4.1 | Dry-run preview | `{ "action": "start", "dryRun": true }` | HTTP `200`/`201`, status remains `new` (no DB mutation) |
| 4.2 | Start work | `{ "action": "start", "comment": "Starting work" }` | Status becomes `in_progress` |
| 4.3 | Confirm filter | `GET /api/v1/tickets?assigneeId=<SIM_ASSIGNEE_ID>&status=in_progress` | `childTicketId` is present in list |
| 4.4 | Put on hold | `{ "action": "hold", "comment": "Waiting on customer input" }` | Status becomes `on_hold` |
| 4.5 | Resume work | `{ "action": "resume", "comment": "Customer responded" }` | Status becomes `in_progress` |
| 4.6 | Complete ticket | `{ "action": "complete", "comment": "Issue resolved" }` | Status becomes `completed` |
| 4.7 | Reopen ticket | `{ "action": "reopen", "comment": "Reopening for QA verification" }` | Status leaves `completed` (reopened) |

### Phase 5: Events, Comments & Audit History
1. **Add Comment Event**
   - **Call:** `POST /api/v1/tickets/:childTicketId/comments`
   - **Payload:** `{ "comment": "[SIM <runId>] QA verification note" }`
   - **Assertions:** HTTP `201` (or `200`).
2. **Fetch Full Task History**
   - **Call:** `GET /api/v1/tasks/:taskId/history`
   - **Assertions:**
     - HTTP `200`
     - Returned activity log contains entries for ticket creation, update/assignment, status transitions, and comment event.

### Phase 6: Negative Guardrail Checks (Optional `--with-negative` flag)
- Invalid ticket ID (`GET /api/v1/tasks/999999999`) → expect `404`.
- Missing auth header → expect `401`.
- Invalid transition action (`{ "action": "invalid_action" }`) → expect `400`.
- Invalid status query value (`GET /api/v1/tickets?status=unknown`) → expect `400`.

---

## 6. Console Output & Reporting

At the end of execution, print a structured summary table:

```text
=== Ticketing Simulation Summary (runId: sim-20261225-140000) ===
[PASS] 0.1  Health ready check                    (200, 42ms)
[PASS] 1.1  Create intake root ticket             (201, 58ms)  taskId=12, ticketId=45
[PASS] 1.2  Create child ticket                   (201, 31ms)  ticketId=46
[PASS] 2.1  Update child ticket fields            (200, 27ms)
[PASS] 2.2  Assign user (assigneeId=202)          (200, 24ms)
...
Passed: 16 / 16 | Failed: 0 | Duration: 612ms
```

- Exit code `0` when all steps pass.
- Exit code `1` on any failed step (prints HTTP status, response body excerpt, and failing assertion).
- If `SIM_REPORT_PATH` is set, write full step results (request, status, duration, error) as JSON for CI or QA archiving.

---

## 7. Implementation Checklist

- [ ] **Step 1:** Create `ticketing-backend/scripts/simulate-ticketing.js` with `.env` loader, JWT/API-key auth helper, HTTP request helper, and assertion utilities.
- [ ] **Step 2:** Implement Phases 0–5 (Health → Create → Update/Assign → Lists → Transitions → Comments/History) with dynamic ID chaining.
- [ ] **Step 3:** Add Phase 6 negative guardrail checks behind `--with-negative`.
- [ ] **Step 4:** Add `"simulate": "node scripts/simulate-ticketing.js"` to `ticketing-backend/package.json`.
- [ ] **Step 5:** Run `npm run simulate` twice against a live local server (with PostgreSQL running and migrations applied) to confirm repeatability and zero ID collisions.
- [ ] **Step 6:** Share `README.md` + `scripts/simulate-ticketing.js` with the testing team.

---

## 8. Prerequisites Before Running

1. PostgreSQL is running and matches `DATABASE_URL` in `ticketing-backend/.env`.
2. Migrations have been executed (`RUN_MIGRATIONS=true` on startup or tables already created).
3. `ticketing-backend` is running (`npm run start:dev` or `npm start`) and `GET /health/ready` returns `200`.
4. `JWT_SECRET` (or `SERVICE_API_KEYS`) is configured in `.env`.
