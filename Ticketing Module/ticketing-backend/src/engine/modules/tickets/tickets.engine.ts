import { randomUUID } from 'crypto';
import { Op } from 'sequelize';
import { DomainError } from '../../errors/domain-error';
import { getTicketingSequelize } from '../../init';
import { Task, Ticket, TicketApproval, TicketDependency } from '../../models';
import {
  AddTicketInput,
  StatusBeforeHold,
  TicketingContext,
  TicketStatus,
  TransitionInput,
  UpdateTicketInput
} from '../../types';
import { recordActivity } from '../activity/activity.engine';
import { loadTaskTreeInTx } from '../tasks/tasks.engine';
import { assertNoDependencyCycle } from '../workflow-rules';

class DryRunAbort extends Error {
  constructor(public readonly preview: { wouldCompleteTask: boolean; targetStatus: TicketStatus }) {
    super('DRY_RUN_ROLLBACK');
  }
}

/**
 * Transitions a ticket (start | complete | hold | resume | reopen) atomically under a task-row LOCK.UPDATE lock.
 */
export async function transition(
  ctx: TicketingContext,
  ticketId: number,
  input: TransitionInput
): Promise<{ ticket: Ticket; wouldCompleteTask: boolean }> {
  const initialTicket = await Ticket.findOne({ where: { id: ticketId, tenantId: ctx.tenantId } });
  if (!initialTicket) {
    throw new DomainError('NOT_FOUND', `Ticket ${ticketId} not found.`);
  }

  const sequelize = getTicketingSequelize();

  try {
    return await sequelize.transaction(async (transaction) => {
      const task = await Task.findOne({
        where: { id: initialTicket.taskId, tenantId: ctx.tenantId },
        lock: transaction.LOCK.UPDATE,
        transaction
      });
      if (!task) {
        throw new DomainError('NOT_FOUND', `Task ${initialTicket.taskId} not found.`);
      }

      const allTickets = await Ticket.findAll({
        where: { taskId: task.id, tenantId: ctx.tenantId },
        order: [
          ['sequence', 'ASC'],
          ['id', 'ASC']
        ],
        transaction
      });

      const byId = new Map<number, Ticket>(allTickets.map((t) => [Number(t.id), t]));
      const childrenByParent = new Map<number, Ticket[]>();
      let rootTicket: Ticket | null = null;

      for (const t of allTickets) {
        if (t.parentId === null) {
          rootTicket = t;
        } else {
          const parentKey = Number(t.parentId);
          const arr = childrenByParent.get(parentKey) ?? [];
          arr.push(t);
          childrenByParent.set(parentKey, arr);
        }
      }

      if (!rootTicket) {
        throw new DomainError('NOT_FOUND', 'Root ticket missing.');
      }
      if (rootTicket.status === 'completed') {
        throw new DomainError('TICKET_COMPLETED', 'Completed tasks are permanently read-only.');
      }

      const targetId = Number(ticketId);
      const target = byId.get(targetId);
      if (!target) {
        throw new DomainError('NOT_FOUND', `Ticket ${ticketId} not found.`);
      }
      const deps = await TicketDependency.findAll({
        where: { itemId: allTickets.map((t) => t.id) },
        transaction
      });

      const tree = await loadTaskTreeInTx(ctx.tenantId, task.id, transaction);
      const nodeById = new Map<number, { isBlocked: boolean; blockedBy: unknown[] }>();
      const indexTree = (n: typeof tree.root): void => {
        nodeById.set(Number(n.id), { isBlocked: n.isBlocked, blockedBy: n.blockedBy });
        n.children.forEach(indexTree);
      };
      indexTree(tree.root);

      const actionId = randomUUID();
      const now = new Date();

      const getDescendants = (rootId: number): Ticket[] => {
        const result: Ticket[] = [];
        const queue = [...(childrenByParent.get(Number(rootId)) ?? [])];
        while (queue.length > 0) {
          const cur = queue.shift()!;
          result.push(cur);
          queue.push(...(childrenByParent.get(Number(cur.id)) ?? []));
        }
        return result;
      };

      const getAncestors = (item: Ticket): Ticket[] => {
        const ancestors: Ticket[] = [];
        let curParentId = item.parentId === null ? null : Number(item.parentId);
        while (curParentId !== null) {
          const p = byId.get(curParentId);
          if (!p) break;
          ancestors.push(p);
          curParentId = p.parentId === null ? null : Number(p.parentId);
        }
        return ancestors;
      };

      const setStatus = async (
        t: Ticket,
        newStatus: TicketStatus,
        cause: 'direct' | 'cascade' | 'rollup',
        extraPatch: Partial<Ticket> = {}
      ): Promise<void> => {
        const oldStatus = t.status;
        if (oldStatus === newStatus && Object.keys(extraPatch).length === 0) return;
        await t.update({ status: newStatus, updatedBy: ctx.actor.id, ...extraPatch }, { transaction });
        await recordActivity({
          tenantId: ctx.tenantId,
          taskId: task.id,
          ticketId: t.id,
          type: 'status_changed',
          changes: { status: { old: oldStatus, new: newStatus } },
          comment: cause === 'direct' ? (input.comment ?? null) : null,
          cause,
          actionId,
          actorId: ctx.actor.id,
          transaction
        });
      };

      if (input.action === 'start') {
        if (target.status !== 'new') {
          throw new DomainError('INVALID_TRANSITION', `Cannot start ticket in status '${target.status}'.`);
        }
        const blockInfo = nodeById.get(Number(target.id));
        if (blockInfo?.isBlocked) {
          throw new DomainError('BLOCKED', 'Ticket is blocked by unfinished prerequisites.', {
            blockedBy: blockInfo.blockedBy
          });
        }
        await setStatus(target, 'in_progress', 'direct', { startedAt: target.startedAt ?? now });
        for (const anc of getAncestors(target)) {
          if (anc.status === 'new') {
            await setStatus(anc, 'in_progress', 'rollup', { startedAt: anc.startedAt ?? now });
          }
        }
      } else if (input.action === 'complete') {
        if (target.status !== 'new' && target.status !== 'in_progress') {
          throw new DomainError('INVALID_TRANSITION', `Cannot complete ticket in status '${target.status}'.`);
        }
        const blockInfo = nodeById.get(Number(target.id));
        if (blockInfo?.isBlocked) {
          throw new DomainError('BLOCKED', 'Ticket is blocked by unfinished prerequisites.', {
            blockedBy: blockInfo.blockedBy
          });
        }

        const descendants = getDescendants(Number(target.id));
        const approvalBlockers = descendants.filter((d) => d.status !== 'completed' && d.requiresApproval);
        const needsOverrideComment =
          input.overrideApprovals && (approvalBlockers.length > 0 || target.requiresApproval);

        if (approvalBlockers.length > 0 && !input.overrideApprovals) {
          throw new DomainError('APPROVAL_REQUIRED', 'Unapproved child tickets exist.', {
            blockingItems: approvalBlockers.map((b) => ({ id: b.id, title: b.title }))
          });
        }
        if (needsOverrideComment && !input.comment?.trim()) {
          throw new DomainError('INVALID_INPUT', 'A comment is required when overriding approvals.');
        }

        const subtreeIds = new Set<number>([Number(target.id), ...descendants.map((d) => Number(d.id))]);
        for (const dep of deps) {
          if (subtreeIds.has(Number(dep.itemId)) && !subtreeIds.has(Number(dep.dependsOnId))) {
            const prereq = byId.get(Number(dep.dependsOnId));
            if (prereq && prereq.status !== 'completed') {
              throw new DomainError('BLOCKED', 'Descendant depends on unfinished work outside this subtree.', {
                blockedBy: [{ id: prereq.id, title: prereq.title, status: prereq.status }]
              });
            }
          }
        }

        for (const desc of descendants) {
          if (desc.status !== 'completed') {
            if (desc.requiresApproval && input.overrideApprovals) {
              await TicketApproval.update(
                { state: 'overridden', decidedBy: ctx.actor.id, decidedAt: now, comment: input.comment },
                { where: { itemId: desc.id, state: 'pending' }, transaction }
              );
            }
            await setStatus(desc, 'completed', 'cascade', {
              finishedAt: now,
              statusBeforeHold: null,
              holdSourceId: null
            });
          }
        }

        if (target.requiresApproval && !input.overrideApprovals) {
          await setStatus(target, 'pending_approval', 'direct');
          await TicketApproval.create(
            { itemId: target.id, state: 'pending', requestedBy: ctx.actor.id, requestedAt: now },
            { transaction }
          );
        } else {
          if (target.requiresApproval && input.overrideApprovals) {
            await TicketApproval.update(
              { state: 'overridden', decidedBy: ctx.actor.id, decidedAt: now, comment: input.comment },
              { where: { itemId: target.id, state: 'pending' }, transaction }
            );
          }
          await setStatus(target, 'completed', 'direct', { finishedAt: now });

          if (task.tenantTaskTemplateId !== null) {
            for (const anc of getAncestors(target)) {
              if (!anc.autoComplete || anc.status === 'completed') break;
              const kids = childrenByParent.get(Number(anc.id)) ?? [];
              if (kids.every((k) => k.status === 'completed')) {
                if (anc.requiresApproval && !input.overrideApprovals) {
                  await setStatus(anc, 'pending_approval', 'rollup');
                  await TicketApproval.create(
                    { itemId: anc.id, state: 'pending', requestedBy: ctx.actor.id, requestedAt: now },
                    { transaction }
                  );
                  break;
                } else {
                  if (anc.requiresApproval && input.overrideApprovals) {
                    await TicketApproval.update(
                      { state: 'overridden', decidedBy: ctx.actor.id, decidedAt: now, comment: input.comment },
                      { where: { itemId: anc.id, state: 'pending' }, transaction }
                    );
                  }
                  await setStatus(anc, 'completed', 'rollup', { finishedAt: now });
                }
              } else {
                break;
              }
            }
          }
        }
      } else if (input.action === 'hold') {
        if (target.status === 'completed' || target.status === 'on_hold') {
          throw new DomainError('INVALID_TRANSITION', `Cannot hold ticket in status '${target.status}'.`);
        }
        const prev = target.status as StatusBeforeHold;
        await setStatus(target, 'on_hold', 'direct', {
          statusBeforeHold: prev,
          holdSourceId: target.id
        });
        for (const desc of getDescendants(target.id)) {
          if (desc.status !== 'completed' && desc.status !== 'on_hold') {
            await setStatus(desc, 'on_hold', 'cascade', {
              statusBeforeHold: desc.status as StatusBeforeHold,
              holdSourceId: target.id
            });
          }
        }
      } else if (input.action === 'resume') {
        if (target.status !== 'on_hold') {
          throw new DomainError('INVALID_TRANSITION', `Cannot resume ticket in status '${target.status}'.`);
        }
        if (getAncestors(target).some((a) => a.status === 'on_hold')) {
          throw new DomainError('HELD_BY_PARENT', 'Cannot resume while an ancestor ticket is on hold.');
        }
        const resumeStatus = target.statusBeforeHold ?? 'in_progress';
        const sourceId = target.holdSourceId;
        await setStatus(target, resumeStatus, 'direct', { statusBeforeHold: null, holdSourceId: null });
        if (sourceId !== null) {
          for (const desc of getDescendants(target.id)) {
            if (desc.status === 'on_hold' && desc.holdSourceId === sourceId) {
              await setStatus(desc, desc.statusBeforeHold ?? 'in_progress', 'cascade', {
                statusBeforeHold: null,
                holdSourceId: null
              });
            }
          }
        }
      } else if (input.action === 'reopen') {
        if (target.status !== 'completed') {
          throw new DomainError('INVALID_TRANSITION', 'Only completed tickets can be reopened.');
        }
        if (!input.comment?.trim()) {
          throw new DomainError('INVALID_INPUT', 'A comment is required when reopening a ticket.');
        }
        const blockInfo = nodeById.get(Number(target.id));
        if (blockInfo?.isBlocked) {
          throw new DomainError('BLOCKED', 'Cannot reopen while blocked by unfinished prerequisites.');
        }
        if (getAncestors(target).some((a) => a.status === 'on_hold')) {
          throw new DomainError('HELD_BY_PARENT', 'Cannot reopen while an ancestor ticket is on hold.');
        }
        await setStatus(target, 'in_progress', 'direct', { autoComplete: false, finishedAt: null });
        for (const anc of getAncestors(target)) {
          if (anc.status === 'completed' || anc.status === 'pending_approval') {
            if (anc.status === 'pending_approval') {
              await TicketApproval.update(
                { state: 'cancelled', updatedBy: ctx.actor.id, updatedAt: now },
                { where: { itemId: anc.id, state: 'pending' }, transaction }
              );
            }
            await setStatus(anc, 'in_progress', 'rollup', { finishedAt: null });
          }
        }
      }

      const wouldCompleteTask = (rootTicket.status as TicketStatus) === 'completed';
      if (input.dryRun) {
        throw new DryRunAbort({ wouldCompleteTask, targetStatus: target.status });
      }
      return { ticket: target, wouldCompleteTask };
    });
  } catch (err) {
    if (err instanceof DryRunAbort) {
      return { ticket: initialTicket, wouldCompleteTask: err.preview.wouldCompleteTask };
    }
    throw err;
  }
}

/**
 * Adds a child ticket to an ad-hoc task (refused on template-based tasks).
 */
export async function addTicket(
  ctx: TicketingContext,
  taskId: number,
  input: AddTicketInput
): Promise<Ticket> {
  const sequelize = getTicketingSequelize();

  return sequelize.transaction(async (transaction) => {
    const task = await Task.findOne({
      where: { id: taskId, tenantId: ctx.tenantId },
      lock: transaction.LOCK.UPDATE,
      transaction
    });
    if (!task) {
      throw new DomainError('NOT_FOUND', `Task ${taskId} not found.`);
    }
    if (task.tenantTaskTemplateId !== null) {
      throw new DomainError('TEMPLATE_ITEMS_ONLY', 'Cannot add manual tickets to a template-based task.');
    }

    const parent = await Ticket.findOne({
      where: { id: input.parentId, taskId: task.id, tenantId: ctx.tenantId },
      transaction
    });
    if (!parent) {
      throw new DomainError('NOT_FOUND', `Parent ticket ${input.parentId} not found in task ${taskId}.`);
    }
    if (parent.status === 'completed' || parent.status === 'pending_approval') {
      throw new DomainError('INVALID_TRANSITION', `Cannot add child under parent in status '${parent.status}'.`);
    }

    const newStatus: TicketStatus = parent.status === 'on_hold' ? 'on_hold' : 'new';
    const created = await Ticket.create(
      {
        tenantId: ctx.tenantId,
        taskId: task.id,
        tenantTaskTemplateItemId: null,
        parentId: parent.id,
        title: input.title.trim(),
        sequence: input.sequence ?? 0,
        status: newStatus,
        statusBeforeHold: newStatus === 'on_hold' ? 'new' : null,
        holdSourceId: newStatus === 'on_hold' ? parent.holdSourceId : null,
        requiresApproval: input.requiresApproval ?? false,
        approverRole: input.approverRole ?? null,
        assigneeId: input.assigneeId ?? null,
        dueAt: input.dueAt ? new Date(input.dueAt) : null,
        metadata: input.metadata ?? {},
        autoComplete: false,
        createdBy: ctx.actor.id
      },
      { transaction }
    );

    if (input.dependsOnIds && input.dependsOnIds.length > 0) {
      const taskTicketIds = (
        await Ticket.findAll({ where: { taskId: task.id }, attributes: ['id'], transaction })
      ).map((t) => t.id);
      const existingDeps =
        taskTicketIds.length === 0
          ? []
          : await TicketDependency.findAll({ where: { itemId: taskTicketIds }, transaction });

      const edges = existingDeps.map((d) => ({ itemId: d.itemId, dependsOnId: d.dependsOnId }));
      for (const depId of input.dependsOnIds) {
        const sibling = await Ticket.findOne({
          where: { id: depId, taskId: task.id, parentId: parent.id },
          transaction
        });
        if (!sibling) {
          throw new DomainError('INVALID_INPUT', `Dependency ${depId} must be a sibling under parent ${parent.id}.`);
        }
        assertNoDependencyCycle(edges, created.id, depId);
        edges.push({ itemId: created.id, dependsOnId: depId });
        await TicketDependency.create({ itemId: created.id, dependsOnId: depId }, { transaction });
      }
    }

    await recordActivity({
      tenantId: ctx.tenantId,
      taskId: task.id,
      ticketId: created.id,
      type: 'created',
      changes: { status: { new: newStatus } },
      cause: 'direct',
      actionId: randomUUID(),
      actorId: ctx.actor.id,
      transaction
    });

    return created;
  });
}

/**
 * Updates mutable ticket fields (title, assigneeId, dueAt, metadata) while root task is active.
 */
export async function updateTicket(
  ctx: TicketingContext,
  ticketId: number,
  patch: UpdateTicketInput
): Promise<Ticket> {
  const ticket = await Ticket.findOne({ where: { id: ticketId, tenantId: ctx.tenantId } });
  if (!ticket) {
    throw new DomainError('NOT_FOUND', `Ticket ${ticketId} not found.`);
  }

  const root = await Ticket.findOne({ where: { taskId: ticket.taskId, parentId: null } });
  if (root?.status === 'completed') {
    throw new DomainError('TICKET_COMPLETED', 'Completed tasks are permanently read-only.');
  }

  const sequelize = getTicketingSequelize();
  return sequelize.transaction(async (transaction) => {
    const changes: Record<string, unknown> = {};
    if (patch.title !== undefined && patch.title !== ticket.title) {
      changes.title = { old: ticket.title, new: patch.title };
    }
    if (patch.assigneeId !== undefined && patch.assigneeId !== ticket.assigneeId) {
      changes.assigneeId = { old: ticket.assigneeId, new: patch.assigneeId };
    }
    if (patch.dueAt !== undefined) {
      changes.dueAt = { old: ticket.dueAt, new: patch.dueAt };
    }

    await ticket.update(
      {
        title: patch.title ?? ticket.title,
        assigneeId: patch.assigneeId !== undefined ? patch.assigneeId : ticket.assigneeId,
        dueAt: patch.dueAt !== undefined ? (patch.dueAt ? new Date(patch.dueAt) : null) : ticket.dueAt,
        metadata: patch.metadata !== undefined ? patch.metadata : ticket.metadata,
        updatedBy: ctx.actor.id
      },
      { transaction }
    );

    await recordActivity({
      tenantId: ctx.tenantId,
      taskId: ticket.taskId,
      ticketId: ticket.id,
      type: 'field_changed',
      changes,
      comment: patch.comment ?? null,
      cause: 'direct',
      actionId: randomUUID(),
      actorId: ctx.actor.id,
      transaction
    });

    return ticket;
  });
}

/**
 * Queries tickets across tasks (e.g. "My Tickets") with pagination caps.
 */
export async function listTickets(
  ctx: TicketingContext,
  filters: { assigneeId?: number; status?: TicketStatus; dueBefore?: string; page?: number; pageSize?: number }
): Promise<{ data: Ticket[]; meta: { page: number; pageSize: number; total: number } }> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
  const where: Record<string, unknown> = { tenantId: ctx.tenantId };
  if (filters.assigneeId !== undefined) where.assigneeId = filters.assigneeId;
  if (filters.status) where.status = filters.status;
  if (filters.dueBefore) where.dueAt = { [Op.lte]: new Date(filters.dueBefore) };

  const { rows, count } = await Ticket.findAndCountAll({
    where,
    order: [
      ['dueAt', 'ASC'],
      ['id', 'DESC']
    ],
    limit: pageSize,
    offset: (page - 1) * pageSize
  });

  return { data: rows, meta: { page, pageSize, total: count } };
}
