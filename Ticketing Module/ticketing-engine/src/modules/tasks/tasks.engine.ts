import { randomUUID } from 'crypto';
import { Transaction } from 'sequelize';
import { DomainError } from '../../errors/domain-error';
import { getTicketingSequelize } from '../../init';
import {
  Task,
  TaskTemplateDependency,
  TenantTaskTemplate,
  TenantTaskTemplateItem,
  Ticket,
  TicketActivity,
  TicketDependency
} from '../../models';
import { CreateTaskInput, TaskTreeResult, TicketingContext } from '../../types';
import { recordActivity } from '../activity/activity.engine';
import { buildTaskTree } from '../workflow-rules';

/**
 * Loads a task and its full ticket tree in one pass, including recheckRequired flags for reopened prerequisites.
 */
export async function loadTaskTreeInTx(
  tenantId: number,
  taskId: number,
  transaction?: Transaction
): Promise<TaskTreeResult> {
  const task = await Task.findOne({ where: { id: taskId, tenantId }, transaction });
  if (!task) {
    throw new DomainError('NOT_FOUND', `Task ${taskId} not found.`);
  }

  const tickets = await Ticket.findAll({
    where: { taskId: task.id, tenantId },
    order: [
      ['sequence', 'ASC'],
      ['id', 'ASC']
    ],
    transaction
  });

  const ticketIds = tickets.map((t) => t.id);
  const deps =
    ticketIds.length === 0
      ? []
      : await TicketDependency.findAll({
          where: { itemId: ticketIds },
          transaction
        });

  // Derive recheckRequired: any started/completed dependent whose prerequisite was reopened and is not yet completed again.
  const recheckIds = new Set<number>();
  if (deps.length > 0) {
    const statusById = new Map(tickets.map((t) => [t.id, t.status]));
    const nonCompletedPrereqIds = Array.from(
      new Set(deps.map((d) => d.dependsOnId).filter((id) => statusById.get(id) !== 'completed'))
    );
    if (nonCompletedPrereqIds.length > 0) {
      const reopenEvents = await TicketActivity.findAll({
        where: { taskId: task.id, ticketId: nonCompletedPrereqIds, type: 'status_changed' },
        transaction
      });
      const reopenedPrereqIds = new Set<number>();
      for (const ev of reopenEvents) {
        const st = (ev.changes as { status?: { old?: string; new?: string } } | null)?.status;
        if (st?.old === 'completed' && st?.new === 'in_progress') {
          reopenedPrereqIds.add(ev.ticketId);
        }
      }
      for (const d of deps) {
        if (reopenedPrereqIds.has(d.dependsOnId)) {
          const depStatus = statusById.get(d.itemId);
          if (depStatus === 'in_progress' || depStatus === 'pending_approval' || depStatus === 'completed') {
            recheckIds.add(d.itemId);
          }
        }
      }
    }
  }

  return buildTaskTree(
    {
      taskId: task.id,
      tenantId: task.tenantId,
      tenantTaskTemplateId: task.tenantTaskTemplateId,
      subjectType: task.subjectType,
      subjectId: task.subjectId
    },
    tickets.map((t) => ({
      id: t.id,
      parentId: t.parentId,
      title: t.title,
      sequence: t.sequence,
      status: t.status,
      requiresApproval: t.requiresApproval,
      approverRole: t.approverRole,
      assigneeId: t.assigneeId,
      dueAt: t.dueAt,
      metadata: t.metadata,
      statusBeforeHold: t.statusBeforeHold,
      holdSourceId: t.holdSourceId,
      autoComplete: t.autoComplete
    })),
    deps.map((d) => ({ itemId: d.itemId, dependsOnId: d.dependsOnId })),
    recheckIds
  );
}

/**
 * Creates a task from a tenant template (templateCode) or ad-hoc (title), returning the created task tree
 * and a duplicateWarning flag if an active task already exists for the same subject + template.
 */
export async function createTask(
  ctx: TicketingContext,
  input: CreateTaskInput
): Promise<{ task: Task; tree: TaskTreeResult; duplicateWarning: boolean }> {
  if (!input.subjectType?.trim() || !input.subjectId?.trim()) {
    throw new DomainError('INVALID_INPUT', 'subjectType and subjectId are required.');
  }
  if (!input.templateCode && !input.title?.trim()) {
    throw new DomainError('INVALID_INPUT', 'Either templateCode or title must be provided.');
  }

  const sequelize = getTicketingSequelize();
  return sequelize.transaction(async (transaction) => {
    const actionId = randomUUID();
    let template: TenantTaskTemplate | null = null;
    let duplicateWarning = false;

    if (input.templateCode) {
      template = await TenantTaskTemplate.findOne({
        where: { tenantId: ctx.tenantId, code: input.templateCode },
        transaction
      });
      if (!template) {
        throw new DomainError('NOT_FOUND', `Tenant template '${input.templateCode}' not found.`);
      }

      const existingTasks = await Task.findAll({
        where: {
          tenantId: ctx.tenantId,
          tenantTaskTemplateId: template.id,
          subjectType: input.subjectType,
          subjectId: input.subjectId
        },
        transaction
      });
      if (existingTasks.length > 0) {
        const activeRoot = await Ticket.findOne({
          where: {
            taskId: existingTasks.map((t) => t.id),
            parentId: null
          },
          transaction
        });
        if (activeRoot && activeRoot.status !== 'completed') {
          duplicateWarning = true;
        }
      }
    }

    const task = await Task.create(
      {
        tenantId: ctx.tenantId,
        tenantTaskTemplateId: template ? template.id : null,
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        createdBy: ctx.actor.id
      },
      { transaction }
    );

    if (template) {
      const templateItems = await TenantTaskTemplateItem.findAll({
        where: { tenantTaskTemplateId: template.id },
        order: [['id', 'ASC']],
        transaction
      });

      // Order templateItems top-down (root first, then children) so every child is inserted with its real parentId
      // and never violates uq_ticket_root_per_task (UNIQUE(task_id) WHERE parent_id IS NULL).
      const childrenByTemplateParent = new Map<number | null, TenantTaskTemplateItem[]>();
      for (const ti of templateItems) {
        const list = childrenByTemplateParent.get(ti.parentId) ?? [];
        list.push(ti);
        childrenByTemplateParent.set(ti.parentId, list);
      }
      const orderedItems: TenantTaskTemplateItem[] = [];
      const queue: TenantTaskTemplateItem[] = [...(childrenByTemplateParent.get(null) ?? [])];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        orderedItems.push(cur);
        queue.push(...(childrenByTemplateParent.get(cur.id) ?? []));
      }

      const templateItemToTicketId = new Map<number, number>();
      for (const item of orderedItems) {
        const isRoot = item.parentId === null;
        const parentTicketId = isRoot ? null : (templateItemToTicketId.get(item.parentId!) ?? null);
        const createdTicket = await Ticket.create(
          {
            tenantId: ctx.tenantId,
            taskId: task.id,
            tenantTaskTemplateItemId: item.id,
            parentId: parentTicketId,
            title: isRoot && input.title ? input.title : item.title,
            sequence: item.sequence,
            status: 'new',
            requiresApproval: item.requiresApproval,
            approverRole: item.approverRole,
            assigneeId: isRoot ? (input.assigneeId ?? null) : null,
            dueAt: isRoot && input.dueAt ? new Date(input.dueAt) : null,
            metadata: isRoot ? (input.metadata ?? {}) : {},
            autoComplete: true,
            createdBy: ctx.actor.id
          },
          { transaction }
        );
        templateItemToTicketId.set(item.id, createdTicket.id);
        await recordActivity({
          tenantId: ctx.tenantId,
          taskId: task.id,
          ticketId: createdTicket.id,
          type: 'created',
          changes: { status: { new: 'new' } },
          cause: 'direct',
          actionId,
          actorId: ctx.actor.id,
          transaction
        });
      }

      const templateItemIds = templateItems.map((i) => i.id);
      if (templateItemIds.length > 0) {
        const templateDeps = await TaskTemplateDependency.findAll({
          where: { itemId: templateItemIds },
          transaction
        });
        for (const dep of templateDeps) {
          const itemId = templateItemToTicketId.get(dep.itemId);
          const dependsOnId = templateItemToTicketId.get(dep.dependsOnId);
          if (itemId && dependsOnId) {
            await TicketDependency.create({ itemId, dependsOnId }, { transaction });
          }
        }
      }
    } else {
      const rootTicket = await Ticket.create(
        {
          tenantId: ctx.tenantId,
          taskId: task.id,
          tenantTaskTemplateItemId: null,
          parentId: null,
          title: input.title!.trim(),
          sequence: 0,
          status: 'new',
          requiresApproval: false,
          assigneeId: input.assigneeId ?? null,
          dueAt: input.dueAt ? new Date(input.dueAt) : null,
          metadata: input.metadata ?? {},
          autoComplete: false,
          createdBy: ctx.actor.id
        },
        { transaction }
      );
      await recordActivity({
        tenantId: ctx.tenantId,
        taskId: task.id,
        ticketId: rootTicket.id,
        type: 'created',
        changes: { status: { new: 'new' } },
        cause: 'direct',
        actionId,
        actorId: ctx.actor.id,
        transaction
      });
    }

    const tree = await loadTaskTreeInTx(ctx.tenantId, task.id, transaction);
    return { task, tree, duplicateWarning };
  });
}

/**
 * Fetches a single task tree by taskId.
 */
export async function getTask(ctx: TicketingContext, taskId: number): Promise<TaskTreeResult> {
  return loadTaskTreeInTx(ctx.tenantId, taskId);
}

/**
 * Lists tasks filtered by subjectType, subjectId with pagination caps.
 */
export async function listTasks(
  ctx: TicketingContext,
  filters: { subjectType?: string; subjectId?: string; page?: number; pageSize?: number }
): Promise<{ data: Task[]; meta: { page: number; pageSize: number; total: number } }> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
  const where: Record<string, unknown> = { tenantId: ctx.tenantId };
  if (filters.subjectType) where.subjectType = filters.subjectType;
  if (filters.subjectId) where.subjectId = filters.subjectId;

  const { rows, count } = await Task.findAndCountAll({
    where,
    order: [['id', 'DESC']],
    limit: pageSize,
    offset: (page - 1) * pageSize
  });

  return { data: rows, meta: { page, pageSize, total: count } };
}
