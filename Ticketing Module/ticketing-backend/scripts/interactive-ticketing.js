/**
 * Interactive CLI Simulator for Ticketing Module (ticketing-backend)
 *
 * Every selection uses numbered lists so you never have to guess IDs:
 *   - View existing tickets/tasks directly
 *   - Pick tasks, tickets, parents, statuses, assignees, and actions by number
 *
 * Terminology matches the Ticketing Design Document:
 *   - Task (ad-hoc / template-based), Root Ticket (parent_id = NULL), Child Ticket
 *   - Statuses: new | in_progress | pending_approval | on_hold | completed
 *   - Actions:  start | complete | hold | resume | reopen
 *
 * Usage:
 *   npm run simulate:interactive
 */

'use strict';

const fs = require('fs');
const path = require('path');
const readline = require('readline/promises');
const { stdin: input, stdout: output } = require('process');
const jwt = require('jsonwebtoken');

const STATUSES = ['new', 'in_progress', 'pending_approval', 'on_hold', 'completed'];
const ACTIONS = ['start', 'hold', 'resume', 'complete', 'reopen'];

function loadDotEnv() {
  const envPath = path.resolve(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  for (const raw of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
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
const TENANT_ID = Number(process.env.SIM_TENANT_ID || 1);
const ACTOR_ID = Number(process.env.SIM_ACTOR_ID || 101);
const API_KEY = process.env.SIM_API_KEY || '';

function buildAuthHeaders() {
  if (API_KEY) {
    return { 'x-api-key': API_KEY };
  }
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('Missing JWT_SECRET in .env (or set SIM_API_KEY).');
  }
  const token = jwt.sign(
    {
      sub: ACTOR_ID,
      tenantId: TENANT_ID,
      roles: ['TENANT_ADMIN'],
      accountType: 'ORGANIZATION'
    },
    secret,
    { expiresIn: '2h' }
  );
  return { Authorization: `Bearer ${token}` };
}

async function callApi(method, urlPath, { body, auth = true, silent = false } = {}) {
  const headers = { 'Content-Type': 'application/json', ...(auth ? buildAuthHeaders() : {}) };
  const start = Date.now();
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const ms = Date.now() - start;
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!silent) {
    console.log(`\n--> ${method} ${urlPath}  (HTTP ${res.status}, ${ms}ms)`);
  }
  return { status: res.status, ok: res.ok, body: json, ms };
}

function extractItems(res) {
  const payload = res.body?.data;
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === 'object') {
    if (Array.isArray(payload.items)) return payload.items;
    if (Array.isArray(payload.rows)) return payload.rows;
    if (Array.isArray(payload.data)) return payload.data;
  }
  return [];
}

function flattenTree(node, depth = 0, out = []) {
  if (!node) return out;
  out.push({ ...node, depth });
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      flattenTree(child, depth + 1, out);
    }
  }
  return out;
}

function printTaskTree(node, indent = '  ') {
  if (!node) return;
  const assignee = node.assigneeId ?? 'unassigned';
  const flags = [
    node.isBlocked ? 'BLOCKED' : '',
    node.recheckRequired ? 'RECHECK' : '',
    node.requiresApproval ? 'APPROVAL' : ''
  ]
    .filter(Boolean)
    .join(', ');
  const flagStr = flags ? ` [${flags}]` : '';
  console.log(`${indent}#${node.id} (${node.status}) | assignee=${assignee} | ${node.title}${flagStr}`);
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      printTaskTree(child, indent + '  ');
    }
  }
}

function printApiError(res) {
  const err = res.body?.error;
  if (err) {
    console.log(`  [FAILED] ${err.code}: ${err.message}`);
  } else {
    console.log(JSON.stringify(res.body, null, 2));
  }
}

async function ask(rl, label, defaultValue = '') {
  const suffix = defaultValue !== '' && defaultValue !== null ? ` [${defaultValue}]` : '';
  const answer = (await rl.question(`${label}${suffix}: `)).trim();
  return answer === '' ? String(defaultValue ?? '') : answer;
}

async function askBool(rl, label, defaultValue = false) {
  const val = (await ask(rl, `${label} (y/n)`, defaultValue ? 'y' : 'n')).toLowerCase();
  return val === 'y' || val === 'yes' || val === 'true';
}

async function pickFromList(rl, title, items, formatFn) {
  if (items.length === 0) return null;
  console.log(`\n${title}`);
  items.forEach((item, idx) => {
    console.log(`  ${String(idx + 1).padStart(2)}. ${formatFn(item)}`);
  });
  console.log('   0. Cancel');
  const raw = (await rl.question('Select number: ')).trim();
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0 || num > items.length) return null;
  return items[num - 1];
}

async function fetchTasks() {
  const res = await callApi('GET', '/api/v1/tasks?page=1&pageSize=100', { silent: true });
  if (!res.ok) {
    printApiError(res);
    return [];
  }
  return extractItems(res);
}

async function fetchTickets(queryString = 'page=1&pageSize=100') {
  const res = await callApi('GET', `/api/v1/tickets?${queryString}`, { silent: true });
  if (!res.ok) {
    printApiError(res);
    return [];
  }
  return extractItems(res);
}

function formatTask(t) {
  const kind = t.tenantTaskTemplateId ? `template:${t.tenantTaskTemplateId}` : 'ad-hoc';
  return `task_id=${String(t.id).padEnd(3)} | ${kind.padEnd(11)} | subject=${t.subjectId ?? '-'}`;
}

function formatTicket(t) {
  const kind = t.parentId === null || t.parentId === undefined ? 'root' : `child of #${t.parentId}`;
  const assignee = t.assigneeId ?? 'unassigned';
  return `#${String(t.id).padEnd(3)} | task=${String(t.taskId).padEnd(2)} | ${String(t.status).padEnd(16)} | assignee=${String(assignee).padEnd(10)} | ${kind.padEnd(13)} | ${t.title}`;
}

function printTicketsTable(tickets, heading = 'Tickets') {
  console.log(`\n${heading} (${tickets.length}):`);
  if (tickets.length === 0) {
    console.log('  (No tickets found.)');
    return;
  }
  tickets.forEach((t, i) => {
    console.log(`  ${String(i + 1).padStart(2)}. ${formatTicket(t)}`);
  });
}

function getKnownAssignees(tickets) {
  const ids = new Set();
  for (const t of tickets) {
    if (t.assigneeId !== null && t.assigneeId !== undefined) {
      ids.add(Number(t.assigneeId));
    }
  }
  return Array.from(ids).sort((a, b) => a - b);
}

function showMenu() {
  console.log('\n================================================================');
  console.log(` Ticketing Interactive Guide | ${BASE_URL}`);
  console.log(` tenant_id=${TENANT_ID} | actor_id=${ACTOR_ID}`);
  console.log('================================================================');
  console.log('  1. Check Health (server & database)');
  console.log('  2. View Existing Tasks & Task Tree');
  console.log('  3. View / Filter Existing Tickets');
  console.log('  4. Create a Direct Ticket (new Ad-hoc Task + Root Ticket)');
  console.log('  5. Add a Child Ticket (under an existing Ad-hoc Task)');
  console.log('  6. Update a Ticket (title / due_at / comment)');
  console.log('  7. Assign a Ticket to a User');
  console.log('  8. Transition a Ticket Status');
  console.log('  9. Add a Comment to a Ticket');
  console.log('  0. Exit');
}

async function main() {
  const rl = readline.createInterface({ input, output });
  try {
    while (true) {
      showMenu();
      const choice = (await rl.question('\nChoose an option (0-9): ')).trim();
      if (choice === '0' || choice.toLowerCase() === 'q' || choice.toLowerCase() === 'exit') {
        console.log('Goodbye!');
        break;
      }

      try {
        switch (choice) {
          case '1': {
            const res = await callApi('GET', '/health/ready', { auth: false });
            console.log(res.ok ? '  [OK] Server and database are ready.' : '  [FAILED] Server not ready.');
            break;
          }

          case '2': {
            const tasks = await fetchTasks();
            if (tasks.length === 0) {
              console.log('\n  No tasks found. Use option 4 to create a Direct Ticket.');
              break;
            }
            const task = await pickFromList(rl, 'Select a Task to view its ticket tree:', tasks, formatTask);
            if (!task) break;
            const res = await callApi('GET', `/api/v1/tasks/${task.id}`);
            if (!res.ok) {
              printApiError(res);
              break;
            }
            if (res.body?.data?.root) {
              console.log(`\nTask #${task.id} Ticket Tree:`);
              printTaskTree(res.body.data.root);
            }
            break;
          }

          case '3': {
            const allTickets = await fetchTickets();
            printTicketsTable(allTickets, 'All Existing Tickets');
            if (allTickets.length === 0) break;

            console.log('\nOptions:');
            console.log(`  1-${allTickets.length}. Select a ticket to view / act on it`);
            console.log('  a.    Filter by assignee');
            console.log('  s.    Filter by status');
            console.log('  0.    Back to main menu');
            const inputChoice = (await rl.question(`Enter ticket number (1-${allTickets.length}) or filter (a/s/0): `))
              .trim()
              .toLowerCase();

            if (inputChoice === '0' || inputChoice === '') break;

            if (inputChoice === 'a') {
              const assignees = getKnownAssignees(allTickets);
              if (assignees.length === 0) {
                console.log('  No tickets are assigned to anyone yet.');
                break;
              }
              const picked = await pickFromList(rl, 'Select assignee:', assignees, (id) => `assignee_id=${id}`);
              if (picked === null) break;
              const filtered = await fetchTickets(`assigneeId=${picked}&page=1&pageSize=100`);
              printTicketsTable(filtered, `Tickets assigned to user ${picked}`);
              break;
            }

            if (inputChoice === 's') {
              const picked = await pickFromList(rl, 'Select status:', STATUSES, (s) => s);
              if (!picked) break;
              const filtered = await fetchTickets(`status=${picked}&page=1&pageSize=100`);
              printTicketsTable(filtered, `Tickets with status "${picked}"`);
              break;
            }

            const idx = Number(inputChoice);
            if (!Number.isInteger(idx) || idx < 1 || idx > allTickets.length) {
              console.log(`  Invalid choice. Enter 1-${allTickets.length}, a, s, or 0.`);
              break;
            }

            const ticket = allTickets[idx - 1];
            console.log(`\nSelected Ticket #${ticket.id}:`);
            console.log(`  Task ID:     ${ticket.taskId}`);
            console.log(`  Parent ID:   ${ticket.parentId ?? 'NULL (root ticket)'}`);
            console.log(`  Title:       ${ticket.title}`);
            console.log(`  Status:      ${ticket.status}`);
            console.log(`  Assignee ID: ${ticket.assigneeId ?? 'unassigned'}`);
            console.log(`  Due At:      ${ticket.dueAt ?? '-'}`);
            console.log(`  Approval:    ${ticket.requiresApproval ? `yes (${ticket.approverRole ?? 'any'})` : 'no'}`);

            console.log('\nActions for this ticket:');
            console.log('  1. Update ticket (title / due_at / comment)');
            console.log('  2. Assign ticket to a user');
            console.log('  3. Transition ticket status');
            console.log('  4. Add a comment');
            console.log('  0. Back to main menu');
            const act = (await rl.question('Select action: ')).trim();

            if (act === '1') {
              const title = await ask(rl, 'New title (blank to keep)', '');
              const dueAt = await ask(rl, 'New due_at ISO date (blank to keep)', '');
              const comment = await ask(rl, 'Comment / reason (blank to skip)', '');
              const body = {};
              if (title) body.title = title;
              if (dueAt) body.dueAt = dueAt;
              if (comment) body.comment = comment;
              if (Object.keys(body).length === 0) {
                console.log('  Nothing to update.');
                break;
              }
              const res = await callApi('PATCH', `/api/v1/tickets/${ticket.id}`, { body });
              if (!res.ok) printApiError(res);
              else console.log(`  [UPDATED] ticket_id=${ticket.id}`);
            } else if (act === '2') {
              const known = getKnownAssignees(allTickets);
              const options = [
                ...known.map((id) => ({ type: 'id', id, label: `assignee_id=${id}` })),
                { type: 'new', label: 'Enter a new user ID' }
              ];
              const picked = await pickFromList(rl, 'Assign to:', options, (o) => o.label);
              if (!picked) break;
              let assigneeId = picked.id;
              if (picked.type === 'new') {
                assigneeId = Number(await ask(rl, 'Enter new user ID'));
                if (!Number.isInteger(assigneeId) || assigneeId <= 0) {
                  console.log('  Please enter a valid positive integer user ID.');
                  break;
                }
              }
              const comment = await ask(rl, 'Assignment comment (blank to skip)', '');
              const body = { assigneeId };
              if (comment) body.comment = comment;
              const res = await callApi('PATCH', `/api/v1/tickets/${ticket.id}`, { body });
              if (!res.ok) printApiError(res);
              else console.log(`  [ASSIGNED] ticket_id=${ticket.id} -> assignee_id=${assigneeId}`);
            } else if (act === '3') {
              const action = await pickFromList(rl, 'Select transition action:', ACTIONS, (a) => a);
              if (!action) break;
              const comment = await ask(rl, 'Comment (required for reopen)', '');
              const dryRun = await askBool(rl, 'Dry run (preview without saving)?', false);
              const body = { action, dryRun };
              if (comment) body.comment = comment;
              const res = await callApi('POST', `/api/v1/tickets/${ticket.id}/transition`, { body });
              if (!res.ok) printApiError(res);
              else {
                const updated = res.body?.data?.ticket ?? res.body?.data;
                console.log(
                  `  [${dryRun ? 'DRY-RUN' : 'UPDATED'}] ticket_id=${ticket.id} | status=${updated?.status} | wouldCompleteTask=${res.body?.data?.wouldCompleteTask ?? false}`
                );
              }
            } else if (act === '4') {
              const comment = await ask(rl, 'Comment text');
              if (!comment) {
                console.log('  Comment text is required.');
                break;
              }
              const res = await callApi('POST', `/api/v1/tickets/${ticket.id}/comments`, { body: { comment } });
              if (!res.ok) printApiError(res);
              else console.log(`  [COMMENT ADDED] ticket_id=${ticket.id}`);
            }
            break;
          }

          case '4': {
            console.log('\n--- Create Direct Ticket (Ad-hoc Task + Root Ticket) ---');
            const requesterId = await ask(rl, 'subject_id (requesterId)', `subject-${Date.now()}`);
            const title = await ask(rl, 'Root ticket title');
            if (!title) {
              console.log('  Title is required.');
              break;
            }
            const res = await callApi('POST', '/api/v1/direct-tickets', {
              body: { requesterId, title }
            });
            if (!res.ok) {
              printApiError(res);
              break;
            }
            const data = res.body?.data;
            console.log(
              `  [CREATED] task_id=${data?.task?.id} | root ticket_id=${data?.tree?.root?.id} | status=new`
            );
            break;
          }

          case '5': {
            const tasks = await fetchTasks();
            if (tasks.length === 0) {
              console.log('\n  No tasks found. Create a Direct Ticket first (option 4).');
              break;
            }
            const task = await pickFromList(rl, 'Select an Ad-hoc Task:', tasks, formatTask);
            if (!task) break;

            const treeRes = await callApi('GET', `/api/v1/tasks/${task.id}`, { silent: true });
            const nodes = treeRes.ok && treeRes.body?.data?.root ? flattenTree(treeRes.body.data.root) : [];
            const parent = await pickFromList(
              rl,
              `Select parent ticket inside Task #${task.id}:`,
              nodes,
              (n) => `${'  '.repeat(n.depth)}#${n.id} (${n.status}) | ${n.title}`
            );
            if (!parent) break;

            const title = await ask(rl, 'Child ticket title');
            if (!title) {
              console.log('  Title is required.');
              break;
            }
            const sequenceRaw = await ask(rl, 'sequence (display order)', '1');
            const requiresApproval = await askBool(rl, 'requires_approval?', false);

            const res = await callApi('POST', `/api/v1/tasks/${task.id}/tickets`, {
              body: { parentId: Number(parent.id), title, sequence: Number(sequenceRaw) || 1, requiresApproval }
            });
            if (!res.ok) {
              printApiError(res);
              break;
            }
            const created = res.body?.data?.ticket ?? res.body?.data;
            console.log(`  [CREATED] child ticket_id=${created?.id} | parent_id=${parent.id} | task_id=${task.id}`);
            break;
          }

          case '6': {
            const tickets = await fetchTickets();
            if (tickets.length === 0) {
              console.log('\n  No tickets found. Create a Direct Ticket first (option 4).');
              break;
            }
            const ticket = await pickFromList(rl, 'Select a ticket to update:', tickets, formatTicket);
            if (!ticket) break;

            console.log(`  Selected: #${ticket.id} | "${ticket.title}" | status=${ticket.status}`);
            const title = await ask(rl, 'New title (blank to keep)', '');
            const dueAt = await ask(rl, 'New due_at ISO date (e.g. 2026-12-31T00:00:00Z, blank to keep)', '');
            const comment = await ask(rl, 'Comment / reason (blank to skip)', '');

            const body = {};
            if (title) body.title = title;
            if (dueAt) body.dueAt = dueAt;
            if (comment) body.comment = comment;
            if (Object.keys(body).length === 0) {
              console.log('  Nothing to update.');
              break;
            }
            const res = await callApi('PATCH', `/api/v1/tickets/${ticket.id}`, { body });
            if (!res.ok) {
              printApiError(res);
              break;
            }
            const updated = res.body?.data?.ticket ?? res.body?.data;
            console.log(`  [UPDATED] ticket_id=${ticket.id} | title="${updated?.title}" | due_at=${updated?.dueAt ?? '-'}`);
            break;
          }

          case '7': {
            const tickets = await fetchTickets();
            if (tickets.length === 0) {
              console.log('\n  No tickets found. Create a Direct Ticket first (option 4).');
              break;
            }
            const ticket = await pickFromList(rl, 'Select a ticket to assign:', tickets, formatTicket);
            if (!ticket) break;

            const known = getKnownAssignees(tickets);
            const options = [...known.map((id) => ({ type: 'id', id, label: `assignee_id=${id}` })), { type: 'new', label: 'Enter a new user ID' }];
            const picked = await pickFromList(rl, 'Assign to:', options, (o) => o.label);
            if (!picked) break;

            let assigneeId = picked.id;
            if (picked.type === 'new') {
              const raw = await ask(rl, 'Enter new user ID');
              assigneeId = Number(raw);
              if (!Number.isInteger(assigneeId) || assigneeId <= 0) {
                console.log('  Please enter a valid positive integer user ID.');
                break;
              }
            }
            const comment = await ask(rl, 'Assignment comment (blank to skip)', '');
            const body = { assigneeId };
            if (comment) body.comment = comment;

            const res = await callApi('PATCH', `/api/v1/tickets/${ticket.id}`, { body });
            if (!res.ok) {
              printApiError(res);
              break;
            }
            console.log(`  [ASSIGNED] ticket_id=${ticket.id} -> assignee_id=${assigneeId}`);
            break;
          }

          case '8': {
            const tickets = await fetchTickets();
            if (tickets.length === 0) {
              console.log('\n  No tickets found. Create a Direct Ticket first (option 4).');
              break;
            }
            const ticket = await pickFromList(rl, 'Select a ticket to transition:', tickets, formatTicket);
            if (!ticket) break;

            console.log(`  Current status: ${ticket.status} | Title: ${ticket.title}`);
            const action = await pickFromList(rl, 'Select transition action:', ACTIONS, (a) => a);
            if (!action) break;

            const comment = await ask(rl, 'Comment (required for reopen)', '');
            const dryRun = await askBool(rl, 'Dry run (preview without saving)?', false);

            const body = { action, dryRun };
            if (comment) body.comment = comment;

            const res = await callApi('POST', `/api/v1/tickets/${ticket.id}/transition`, { body });
            if (!res.ok) {
              printApiError(res);
              break;
            }
            const updated = res.body?.data?.ticket ?? res.body?.data;
            const mode = dryRun ? 'DRY-RUN' : 'UPDATED';
            console.log(
              `  [${mode}] ticket_id=${ticket.id} | status=${updated?.status} | wouldCompleteTask=${res.body?.data?.wouldCompleteTask ?? false}`
            );
            break;
          }

          case '9': {
            const tickets = await fetchTickets();
            if (tickets.length === 0) {
              console.log('\n  No tickets found. Create a Direct Ticket first (option 4).');
              break;
            }
            const ticket = await pickFromList(rl, 'Select a ticket to comment on:', tickets, formatTicket);
            if (!ticket) break;

            const comment = await ask(rl, 'Comment text');
            if (!comment) {
              console.log('  Comment text is required.');
              break;
            }
            const res = await callApi('POST', `/api/v1/tickets/${ticket.id}/comments`, { body: { comment } });
            if (!res.ok) {
              printApiError(res);
              break;
            }
            console.log(`  [COMMENT ADDED] ticket_id=${ticket.id}`);
            break;
          }

          default:
            console.log('  Please enter a number from 0 to 9.');
        }
      } catch (err) {
        if (err.message === 'fetch failed' || err.cause?.code === 'ECONNREFUSED') {
          console.error(`  [ERROR] Cannot connect to ${BASE_URL}. Start the server first with: npm run start:dev`);
        } else {
          console.error(`  [ERROR] ${err.message}`);
        }
      }
    }
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error('Fatal error:', err.message);
  process.exit(1);
});
