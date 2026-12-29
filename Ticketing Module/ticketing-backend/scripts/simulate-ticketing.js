/**
 * Automated End-to-End Simulation Suite for Ticketing Module (ticketing-backend)
 *
 * Uses terminology strictly aligned with the Ticketing Design Document:
 *   - Entities: Task (subjectType + subjectId), Root Ticket (parent_id = NULL),
 *               Child Ticket (nested work item), Ticket Activity (append-only timeline).
 *   - Statuses: new | in_progress | pending_approval | on_hold | completed
 *   - Actions:  start | complete | hold | resume | reopen (dryRun supported)
 *   - Activity: created | status_changed | field_changed | approval_decided | comment
 *   - Causes:   direct | cascade | rollup
 *
 * Usage:
 *   npm run simulate
 *   node scripts/simulate-ticketing.js --with-negative
 *
 * Environment overrides:
 *   BASE_URL          (default: http://localhost:8000)
 *   SIM_TENANT_ID     (default: 1)
 *   SIM_ACTOR_ID      (default: 101)
 *   SIM_ASSIGNEE_ID   (default: 202)
 *   SIM_API_KEY       (optional: uses x-api-key instead of Bearer JWT)
 *   SIM_REPORT_PATH   (optional: write JSON report to this file path)
 *   JWT_SECRET        (read from environment or .env file)
 */

'use strict';

const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');

function loadDotEnv() {
  const envPath = path.resolve(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadDotEnv();

const BASE_URL = (process.env.BASE_URL || 'http://localhost:8000').replace(/\/+$/, '');
const SIM_TENANT_ID = Number(process.env.SIM_TENANT_ID || 1);
const SIM_ACTOR_ID = Number(process.env.SIM_ACTOR_ID || 101);
const SIM_ASSIGNEE_ID = Number(process.env.SIM_ASSIGNEE_ID || 202);
const SIM_API_KEY = process.env.SIM_API_KEY || '';
const SIM_REPORT_PATH = process.env.SIM_REPORT_PATH || '';
const WITH_NEGATIVE = process.argv.includes('--with-negative');
const RUN_ID = `sim-${new Date().toISOString().replace(/[:.]/g, '-')}`;

function buildAuthHeaders() {
  if (SIM_API_KEY) {
    return { 'x-api-key': SIM_API_KEY };
  }
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('Missing JWT_SECRET (set in .env or environment, or provide SIM_API_KEY).');
  }
  const token = jwt.sign(
    {
      sub: SIM_ACTOR_ID,
      tenantId: SIM_TENANT_ID,
      roles: ['TENANT_ADMIN'],
      accountType: 'ORGANIZATION'
    },
    secret,
    { expiresIn: '1h' }
  );
  return { Authorization: `Bearer ${token}` };
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function unwrapEnvelope(body) {
  if (body && typeof body === 'object' && 'success' in body && 'data' in body) {
    return body.data;
  }
  return body;
}

function extractItems(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === 'object') {
    if (Array.isArray(payload.items)) return payload.items;
    if (Array.isArray(payload.data)) return payload.data;
    if (Array.isArray(payload.rows)) return payload.rows;
  }
  return [];
}

function treeContainsTicket(node, targetId) {
  if (!node || typeof node !== 'object') return false;
  if (Number(node.id) === Number(targetId)) return true;
  if (Array.isArray(node.children)) {
    return node.children.some((child) => treeContainsTicket(child, targetId));
  }
  return false;
}

async function apiRequest(method, urlPath, { body, headers } = {}) {
  const start = Date.now();
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(headers || {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const durationMs = Date.now() - start;
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, ok: res.ok, body: json, durationMs };
}

async function run() {
  const results = [];
  const suiteStart = Date.now();
  const authHeaders = buildAuthHeaders();

  const ctx = {
    taskId: null,
    rootTicketId: null,
    childTicketId: null,
    siblingTicketId: null
  };

  async function step(id, name, fn) {
    const t0 = Date.now();
    try {
      const detail = await fn();
      const durationMs = Date.now() - t0;
      const entry = { id, name, status: 'PASS', durationMs, detail: detail || '' };
      results.push(entry);
      console.log(`[PASS] ${id.padEnd(4)} ${name.padEnd(48)} (${durationMs}ms)${entry.detail ? `  ${entry.detail}` : ''}`);
    } catch (err) {
      const durationMs = Date.now() - t0;
      const entry = { id, name, status: 'FAIL', durationMs, error: err.message };
      results.push(entry);
      console.error(`[FAIL] ${id.padEnd(4)} ${name.padEnd(48)} (${durationMs}ms)  ${err.message}`);
    }
  }

  console.log(`\n=== Ticketing Module Simulation (runId: ${RUN_ID}) ===`);
  console.log(`Target: ${BASE_URL} | auth: ${SIM_API_KEY ? 'x-api-key' : 'Bearer JWT'} | tenant_id: ${SIM_TENANT_ID}\n`);

  // Phase 0: Readiness Check
  await step('0.1', 'Health readiness check', async () => {
    const res = await apiRequest('GET', '/health/ready');
    assert(res.status === 200, `Expected HTTP 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    return `HTTP ${res.status}`;
  });

  if (results[0].status === 'FAIL') {
    printSummary(results, Date.now() - suiteStart);
    process.exit(1);
  }

  // Phase 1: Create Ad-hoc Task & Child Tickets
  await step('1.1', 'Create ad-hoc task with root ticket', async () => {
    const res = await apiRequest('POST', '/api/v1/direct-tickets', {
      headers: authHeaders,
      body: {
        requesterId: `subject-${RUN_ID}`,
        title: `[${RUN_ID}] Root Ticket`,
        metadata: { source: 'simulation', runId: RUN_ID }
      }
    });
    assert(res.status === 200 || res.status === 201, `Expected 200/201, got ${res.status}: ${JSON.stringify(res.body)}`);
    const data = unwrapEnvelope(res.body);
    const taskId = data?.task?.id ?? data?.taskId ?? data?.id;
    const rootTicketId = data?.tree?.root?.id ?? data?.rootTicketId ?? data?.ticket?.id;
    assert(Number.isInteger(Number(taskId)) && Number(taskId) > 0, `Missing task_id: ${JSON.stringify(data)}`);
    assert(Number.isInteger(Number(rootTicketId)) && Number(rootTicketId) > 0, `Missing root ticket_id: ${JSON.stringify(data)}`);
    ctx.taskId = Number(taskId);
    ctx.rootTicketId = Number(rootTicketId);
    return `task_id=${ctx.taskId}, root ticket_id=${ctx.rootTicketId}`;
  });

  await step('1.2', 'Add child ticket (sequence=1)', async () => {
    assert(ctx.taskId && ctx.rootTicketId, 'Skipped: task_id or root ticket_id missing');
    const res = await apiRequest('POST', `/api/v1/tasks/${ctx.taskId}/tickets`, {
      headers: authHeaders,
      body: {
        parentId: ctx.rootTicketId,
        title: `[${RUN_ID}] Child Ticket 1`,
        sequence: 1,
        requiresApproval: false,
        assigneeId: null,
        metadata: { runId: RUN_ID }
      }
    });
    assert(res.status === 200 || res.status === 201, `Expected 200/201, got ${res.status}: ${JSON.stringify(res.body)}`);
    const data = unwrapEnvelope(res.body);
    const childId = data?.ticket?.id ?? data?.id;
    assert(Number.isInteger(Number(childId)) && Number(childId) > 0, `Missing child ticket_id: ${JSON.stringify(data)}`);
    ctx.childTicketId = Number(childId);
    return `ticket_id=${ctx.childTicketId}`;
  });

  await step('1.3', 'Add sibling child ticket (sequence=2)', async () => {
    assert(ctx.taskId && ctx.rootTicketId, 'Skipped: task_id or root ticket_id missing');
    const res = await apiRequest('POST', `/api/v1/tasks/${ctx.taskId}/tickets`, {
      headers: authHeaders,
      body: {
        parentId: ctx.rootTicketId,
        title: `[${RUN_ID}] Child Ticket 2`,
        sequence: 2,
        requiresApproval: false,
        metadata: { runId: RUN_ID }
      }
    });
    assert(res.status === 200 || res.status === 201, `Expected 200/201, got ${res.status}: ${JSON.stringify(res.body)}`);
    const data = unwrapEnvelope(res.body);
    ctx.siblingTicketId = Number(data?.ticket?.id ?? data?.id);
    assert(ctx.siblingTicketId > 0, `Missing sibling ticket_id: ${JSON.stringify(data)}`);
    return `ticket_id=${ctx.siblingTicketId}`;
  });

  // Phase 2: Update Ticket Fields & Assign User
  await step('2.1', 'Update ticket (title, due_at, metadata)', async () => {
    assert(ctx.childTicketId, 'Skipped: ticket_id missing');
    const newTitle = `[${RUN_ID}] Child Ticket 1 (Updated)`;
    const dueAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const res = await apiRequest('PATCH', `/api/v1/tickets/${ctx.childTicketId}`, {
      headers: authHeaders,
      body: {
        title: newTitle,
        dueAt,
        metadata: { updated: true, runId: RUN_ID },
        comment: 'Updated ticket title, due_at, and metadata'
      }
    });
    assert(res.status === 200, `Expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    const ticket = unwrapEnvelope(res.body)?.ticket ?? unwrapEnvelope(res.body);
    assert(ticket?.title === newTitle, `Expected updated title, got: ${ticket?.title}`);
    return `due_at=${dueAt.slice(0, 10)}`;
  });

  await step('2.2', `Assign ticket (assignee_id=${SIM_ASSIGNEE_ID})`, async () => {
    assert(ctx.childTicketId, 'Skipped: ticket_id missing');
    const res = await apiRequest('PATCH', `/api/v1/tickets/${ctx.childTicketId}`, {
      headers: authHeaders,
      body: {
        assigneeId: SIM_ASSIGNEE_ID,
        comment: `Assigned ticket to user ${SIM_ASSIGNEE_ID}`
      }
    });
    assert(res.status === 200, `Expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    const ticket = unwrapEnvelope(res.body)?.ticket ?? unwrapEnvelope(res.body);
    assert(Number(ticket?.assigneeId) === SIM_ASSIGNEE_ID, `Expected assignee_id=${SIM_ASSIGNEE_ID}, got ${ticket?.assigneeId}`);
    return `assignee_id=${ticket.assigneeId}`;
  });

  // Phase 3: List Tickets & Fetch Task Tree
  await step('3.1', 'List tickets across tasks (paginated)', async () => {
    const res = await apiRequest('GET', '/api/v1/tickets?page=1&pageSize=20', { headers: authHeaders });
    assert(res.status === 200, `Expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    const items = extractItems(unwrapEnvelope(res.body));
    assert(Array.isArray(items) && items.length > 0, 'Expected non-empty ticket list');
    return `count=${items.length}`;
  });

  await step('3.2', 'Filter tickets by assignee_id and status=new', async () => {
    assert(ctx.childTicketId, 'Skipped: ticket_id missing');
    const res = await apiRequest(
      'GET',
      `/api/v1/tickets?assigneeId=${SIM_ASSIGNEE_ID}&status=new&page=1&pageSize=50`,
      { headers: authHeaders }
    );
    assert(res.status === 200, `Expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    const items = extractItems(unwrapEnvelope(res.body));
    assert(items.some((t) => Number(t.id) === ctx.childTicketId), `ticket_id=${ctx.childTicketId} missing in filtered list`);
    return `matched ticket_id=${ctx.childTicketId}`;
  });

  await step('3.3', 'List tasks and verify task tree', async () => {
    assert(ctx.taskId && ctx.childTicketId, 'Skipped: task_id or ticket_id missing');
    const listRes = await apiRequest('GET', '/api/v1/tasks?page=1&pageSize=20', { headers: authHeaders });
    assert(listRes.status === 200, `GET /api/v1/tasks expected 200, got ${listRes.status}`);

    const treeRes = await apiRequest('GET', `/api/v1/tasks/${ctx.taskId}`, { headers: authHeaders });
    assert(treeRes.status === 200, `GET /api/v1/tasks/${ctx.taskId} expected 200, got ${treeRes.status}`);
    const treeData = unwrapEnvelope(treeRes.body);
    const rootNode = treeData?.root ?? treeData?.tree?.root;
    assert(treeContainsTicket(rootNode, ctx.rootTicketId), 'Task tree missing root ticket');
    assert(treeContainsTicket(rootNode, ctx.childTicketId), 'Task tree missing child ticket');
    return `task_id=${ctx.taskId} tree verified`;
  });

  // Phase 4: Status Transitions (start -> hold -> resume -> complete -> reopen)
  await step('4.1', 'Transition dryRun: start (no state mutation)', async () => {
    assert(ctx.childTicketId, 'Skipped: ticket_id missing');
    const res = await apiRequest('POST', `/api/v1/tickets/${ctx.childTicketId}/transition`, {
      headers: authHeaders,
      body: { action: 'start', dryRun: true }
    });
    assert(res.status === 200 || res.status === 201, `Expected 200/201, got ${res.status}: ${JSON.stringify(res.body)}`);

    const check = await apiRequest(
      'GET',
      `/api/v1/tickets?assigneeId=${SIM_ASSIGNEE_ID}&status=new&page=1&pageSize=50`,
      { headers: authHeaders }
    );
    const stillNew = extractItems(unwrapEnvelope(check.body)).some((t) => Number(t.id) === ctx.childTicketId);
    assert(stillNew, 'dryRun unexpectedly modified ticket status');
    return 'status stayed new';
  });

  await step('4.2', 'Transition: start (new -> in_progress)', async () => {
    assert(ctx.childTicketId, 'Skipped: ticket_id missing');
    const res = await apiRequest('POST', `/api/v1/tickets/${ctx.childTicketId}/transition`, {
      headers: authHeaders,
      body: { action: 'start', comment: 'Transition action: start' }
    });
    assert(res.status === 200 || res.status === 201, `Expected 200/201, got ${res.status}: ${JSON.stringify(res.body)}`);
    const ticket = unwrapEnvelope(res.body)?.ticket ?? unwrapEnvelope(res.body);
    assert(ticket?.status === 'in_progress', `Expected in_progress, got ${ticket?.status}`);
    return `status=${ticket.status}`;
  });

  await step('4.3', 'Filter tickets by assignee_id and status=in_progress', async () => {
    assert(ctx.childTicketId, 'Skipped: ticket_id missing');
    const res = await apiRequest(
      'GET',
      `/api/v1/tickets?assigneeId=${SIM_ASSIGNEE_ID}&status=in_progress&page=1&pageSize=50`,
      { headers: authHeaders }
    );
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const found = extractItems(unwrapEnvelope(res.body)).some((t) => Number(t.id) === ctx.childTicketId);
    assert(found, `ticket_id=${ctx.childTicketId} missing in status=in_progress`);
    return `matched ticket_id=${ctx.childTicketId}`;
  });

  await step('4.4', 'Transition: hold (in_progress -> on_hold)', async () => {
    assert(ctx.childTicketId, 'Skipped: ticket_id missing');
    const res = await apiRequest('POST', `/api/v1/tickets/${ctx.childTicketId}/transition`, {
      headers: authHeaders,
      body: { action: 'hold', comment: 'Transition action: hold' }
    });
    assert(res.status === 200 || res.status === 201, `Expected 200/201, got ${res.status}: ${JSON.stringify(res.body)}`);
    const ticket = unwrapEnvelope(res.body)?.ticket ?? unwrapEnvelope(res.body);
    assert(ticket?.status === 'on_hold', `Expected on_hold, got ${ticket?.status}`);
    return `status=${ticket.status}`;
  });

  await step('4.5', 'Transition: resume (on_hold -> status_before_hold)', async () => {
    assert(ctx.childTicketId, 'Skipped: ticket_id missing');
    const res = await apiRequest('POST', `/api/v1/tickets/${ctx.childTicketId}/transition`, {
      headers: authHeaders,
      body: { action: 'resume', comment: 'Transition action: resume' }
    });
    assert(res.status === 200 || res.status === 201, `Expected 200/201, got ${res.status}: ${JSON.stringify(res.body)}`);
    const ticket = unwrapEnvelope(res.body)?.ticket ?? unwrapEnvelope(res.body);
    assert(ticket?.status === 'in_progress', `Expected in_progress, got ${ticket?.status}`);
    return `status=${ticket.status}`;
  });

  await step('4.6', 'Transition: complete (in_progress -> completed)', async () => {
    assert(ctx.childTicketId, 'Skipped: ticket_id missing');
    const res = await apiRequest('POST', `/api/v1/tickets/${ctx.childTicketId}/transition`, {
      headers: authHeaders,
      body: { action: 'complete', comment: 'Transition action: complete' }
    });
    assert(res.status === 200 || res.status === 201, `Expected 200/201, got ${res.status}: ${JSON.stringify(res.body)}`);
    const ticket = unwrapEnvelope(res.body)?.ticket ?? unwrapEnvelope(res.body);
    assert(ticket?.status === 'completed', `Expected completed, got ${ticket?.status}`);
    return `status=${ticket.status}`;
  });

  await step('4.7', 'Transition: reopen (completed -> in_progress)', async () => {
    assert(ctx.childTicketId, 'Skipped: ticket_id missing');
    const res = await apiRequest('POST', `/api/v1/tickets/${ctx.childTicketId}/transition`, {
      headers: authHeaders,
      body: { action: 'reopen', comment: 'Transition action: reopen (sets auto_complete=false)' }
    });
    assert(res.status === 200 || res.status === 201, `Expected 200/201, got ${res.status}: ${JSON.stringify(res.body)}`);
    const ticket = unwrapEnvelope(res.body)?.ticket ?? unwrapEnvelope(res.body);
    assert(ticket?.status !== 'completed', `Expected reopened status, got ${ticket?.status}`);
    return `status=${ticket.status}`;
  });

  // Phase 5: Ticket Activity Timeline
  await step('5.1', 'Add comment to ticket_activity', async () => {
    assert(ctx.childTicketId, 'Skipped: ticket_id missing');
    const res = await apiRequest('POST', `/api/v1/tickets/${ctx.childTicketId}/comments`, {
      headers: authHeaders,
      body: { comment: `[${RUN_ID}] Ticket activity comment entry` }
    });
    assert(res.status === 200 || res.status === 201, `Expected 200/201, got ${res.status}: ${JSON.stringify(res.body)}`);
    return `HTTP ${res.status}`;
  });

  await step('5.2', 'Verify task ticket_activity timeline', async () => {
    assert(ctx.taskId, 'Skipped: task_id missing');
    const res = await apiRequest('GET', `/api/v1/tasks/${ctx.taskId}/history`, { headers: authHeaders });
    assert(res.status === 200, `Expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    const events = extractItems(unwrapEnvelope(res.body));
    assert(Array.isArray(events) && events.length >= 5, `Expected >=5 activity rows, got ${events.length}`);
    const types = new Set(events.map((e) => e.type));
    assert(types.has('status_changed'), 'ticket_activity missing type=status_changed');
    assert(types.has('comment'), 'ticket_activity missing type=comment');
    return `events=${events.length}, types=[${Array.from(types).join(', ')}]`;
  });

  // Phase 6: Optional Guardrail Checks (--with-negative)
  if (WITH_NEGATIVE) {
    await step('6.1', 'Reject missing auth header (401)', async () => {
      const res = await apiRequest('GET', '/api/v1/tickets');
      assert(res.status === 401, `Expected 401, got ${res.status}`);
      return `HTTP ${res.status}`;
    });

    await step('6.2', 'Reject unknown task_id (404)', async () => {
      const res = await apiRequest('GET', '/api/v1/tasks/999999999', { headers: authHeaders });
      assert(res.status === 404, `Expected 404, got ${res.status}`);
      return `HTTP ${res.status}`;
    });

    await step('6.3', 'Reject invalid transition action (400)', async () => {
      assert(ctx.childTicketId, 'Skipped: ticket_id missing');
      const res = await apiRequest('POST', `/api/v1/tickets/${ctx.childTicketId}/transition`, {
        headers: authHeaders,
        body: { action: 'invalid_action' }
      });
      assert(res.status === 400, `Expected 400, got ${res.status}`);
      return `HTTP ${res.status}`;
    });

    await step('6.4', 'Reject invalid ticket status filter (400)', async () => {
      const res = await apiRequest('GET', '/api/v1/tickets?status=unknown_status', { headers: authHeaders });
      assert(res.status === 400, `Expected 400, got ${res.status}`);
      return `HTTP ${res.status}`;
    });
  }

  const totalDurationMs = Date.now() - suiteStart;
  printSummary(results, totalDurationMs);

  if (SIM_REPORT_PATH) {
    const outPath = path.resolve(SIM_REPORT_PATH);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(
      outPath,
      JSON.stringify({ runId: RUN_ID, baseUrl: BASE_URL, totalDurationMs, results }, null, 2),
      'utf8'
    );
    console.log(`JSON report written to: ${outPath}`);
  }

  const failed = results.filter((r) => r.status === 'FAIL').length;
  process.exit(failed > 0 ? 1 : 0);
}

function printSummary(results, totalDurationMs) {
  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  console.log('\n=== Ticketing Module Simulation Summary ===');
  console.log(`Passed: ${passed} / ${results.length} | Failed: ${failed} | Duration: ${totalDurationMs}ms\n`);
}

run().catch((err) => {
  console.error('Simulation fatal error:', err.message);
  process.exit(1);
});
