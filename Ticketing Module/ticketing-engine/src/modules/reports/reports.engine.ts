import { Op } from 'sequelize';
import {
  Task,
  TenantTaskTemplate,
  TenantTaskTemplateItem,
  Ticket,
  TicketApproval
} from '../../models';
import { TicketingContext } from '../../types';

function computePercentile(sortedValues: number[], p: number): number | null {
  if (sortedValues.length === 0) return null;
  const idx = Math.ceil(p * sortedValues.length) - 1;
  return sortedValues[Math.max(0, Math.min(idx, sortedValues.length - 1))];
}

/**
 * Per-template task summary using Sequelize ORM: active vs completed counts, avg & P90 completion time.
 */
export async function taskSummary(ctx: TicketingContext): Promise<unknown[]> {
  const [tasks, rootTickets, templates] = await Promise.all([
    Task.findAll({ where: { tenantId: ctx.tenantId } }),
    Ticket.findAll({ where: { tenantId: ctx.tenantId, parentId: null } }),
    TenantTaskTemplate.findAll({ where: { tenantId: ctx.tenantId } })
  ]);

  const rootByTaskId = new Map(rootTickets.map((r) => [r.taskId, r]));
  const templateById = new Map(templates.map((t) => [t.id, t]));

  const groups = new Map<
    string,
    { templateCode: string; templateName: string; activeCount: number; completedCount: number; durations: number[] }
  >();

  for (const task of tasks) {
    const root = rootByTaskId.get(task.id);
    if (!root) continue;

    const tpl = task.tenantTaskTemplateId ? templateById.get(task.tenantTaskTemplateId) : null;
    const templateCode = tpl?.code ?? 'NO_TEMPLATE';
    const templateName = tpl?.name ?? 'No template';

    const entry = groups.get(templateCode) ?? {
      templateCode,
      templateName,
      activeCount: 0,
      completedCount: 0,
      durations: []
    };

    if (root.status === 'completed') {
      entry.completedCount += 1;
      if (root.finishedAt && task.createdAt) {
        entry.durations.push((root.finishedAt.getTime() - task.createdAt.getTime()) / 1000);
      }
    } else {
      entry.activeCount += 1;
    }
    groups.set(templateCode, entry);
  }

  return Array.from(groups.values())
    .sort((a, b) => a.templateCode.localeCompare(b.templateCode))
    .map((g) => {
      const sorted = [...g.durations].sort((a, b) => a - b);
      const avg = sorted.length === 0 ? null : sorted.reduce((s, v) => s + v, 0) / sorted.length;
      return {
        template_code: g.templateCode,
        template_name: g.templateName,
        active_count: g.activeCount,
        completed_count: g.completedCount,
        avg_completion_seconds: avg,
        p90_completion_seconds: computePercentile(sorted, 0.9)
      };
    });
}

/**
 * Average active duration per template item using Sequelize ORM.
 */
export async function bottlenecks(ctx: TicketingContext): Promise<unknown[]> {
  const tickets = await Ticket.findAll({
    where: {
      tenantId: ctx.tenantId,
      tenantTaskTemplateItemId: { [Op.ne]: null },
      startedAt: { [Op.ne]: null },
      finishedAt: { [Op.ne]: null }
    }
  });

  if (tickets.length === 0) return [];

  const itemIds = Array.from(
    new Set(tickets.map((t) => t.tenantTaskTemplateItemId).filter((id): id is number => id !== null))
  );
  const items = await TenantTaskTemplateItem.findAll({ where: { id: itemIds } });
  const itemById = new Map(items.map((i) => [i.id, i]));

  const stats = new Map<string, { itemKey: string; itemTitle: string; durations: number[] }>();
  for (const tk of tickets) {
    const item = tk.tenantTaskTemplateItemId ? itemById.get(tk.tenantTaskTemplateItemId) : null;
    if (!item || !tk.startedAt || !tk.finishedAt) continue;

    const entry = stats.get(item.key) ?? { itemKey: item.key, itemTitle: item.title, durations: [] };
    entry.durations.push((tk.finishedAt.getTime() - tk.startedAt.getTime()) / 1000);
    stats.set(item.key, entry);
  }

  return Array.from(stats.values())
    .map((s) => ({
      item_key: s.itemKey,
      item_title: s.itemTitle,
      sample_count: s.durations.length,
      avg_active_seconds: s.durations.reduce((a, b) => a + b, 0) / s.durations.length
    }))
    .sort((a, b) => b.avg_active_seconds - a.avg_active_seconds);
}

/**
 * Approval volume and average decision turnaround grouped by approver_role using Sequelize ORM.
 */
export async function approvals(ctx: TicketingContext): Promise<unknown[]> {
  const tickets = await Ticket.findAll({
    where: { tenantId: ctx.tenantId, requiresApproval: true }
  });
  if (tickets.length === 0) return [];

  const ticketById = new Map(tickets.map((t) => [t.id, t]));
  const approvalRows = await TicketApproval.findAll({
    where: { itemId: Array.from(ticketById.keys()) }
  });

  const groups = new Map<
    string,
    { approverRole: string; totalRequests: number; pendingCount: number; durations: number[] }
  >();

  for (const ap of approvalRows) {
    const tk = ticketById.get(ap.itemId);
    if (!tk) continue;

    const role = tk.approverRole ?? 'UNSPECIFIED';
    const entry = groups.get(role) ?? {
      approverRole: role,
      totalRequests: 0,
      pendingCount: 0,
      durations: []
    };

    entry.totalRequests += 1;
    if (ap.state === 'pending') {
      entry.pendingCount += 1;
    }
    if (ap.decidedAt && ap.requestedAt) {
      entry.durations.push((ap.decidedAt.getTime() - ap.requestedAt.getTime()) / 1000);
    }
    groups.set(role, entry);
  }

  return Array.from(groups.values())
    .sort((a, b) => a.approverRole.localeCompare(b.approverRole))
    .map((g) => ({
      approver_role: g.approverRole,
      total_requests: g.totalRequests,
      pending_count: g.pendingCount,
      avg_decision_seconds:
        g.durations.length === 0 ? null : g.durations.reduce((a, b) => a + b, 0) / g.durations.length
    }));
}

/**
 * Unfinished tickets past their due_at timestamp using Sequelize ORM.
 */
export async function overdue(
  ctx: TicketingContext,
  filters: { page?: number; pageSize?: number } = {}
): Promise<Ticket[]> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));

  return Ticket.findAll({
    where: {
      tenantId: ctx.tenantId,
      status: { [Op.ne]: 'completed' },
      dueAt: { [Op.lt]: new Date() }
    },
    attributes: ['id', 'taskId', 'parentId', 'title', 'status', 'assigneeId', 'dueAt'],
    order: [['dueAt', 'ASC']],
    limit: pageSize,
    offset: (page - 1) * pageSize
  });
}
