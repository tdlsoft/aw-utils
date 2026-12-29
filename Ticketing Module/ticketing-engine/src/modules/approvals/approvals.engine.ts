import { randomUUID } from 'crypto';
import { DomainError } from '../../errors/domain-error';
import { getTicketingSequelize } from '../../init';
import { Task, Ticket, TicketApproval } from '../../models';
import { DecideApprovalInput, TicketingContext } from '../../types';
import { recordActivity } from '../activity/activity.engine';

/**
 * Approves or rejects a pending approval request under a task-row LOCK.UPDATE lock.
 */
export async function decideApproval(
  ctx: TicketingContext,
  approvalId: number,
  input: DecideApprovalInput
): Promise<TicketApproval> {
  const approval = await TicketApproval.findByPk(approvalId);
  if (!approval || approval.state !== 'pending') {
    throw new DomainError('NOT_FOUND', `Pending approval ${approvalId} not found.`);
  }

  const item = await Ticket.findOne({ where: { id: approval.itemId, tenantId: ctx.tenantId } });
  if (!item) {
    throw new DomainError('NOT_FOUND', `Ticket for approval ${approvalId} not found.`);
  }
  if (item.approverRole && !ctx.actor.roles.includes(item.approverRole)) {
    throw new DomainError('FORBIDDEN', `Role '${item.approverRole}' is required to decide this approval.`);
  }
  if (input.decision === 'reject' && !input.comment?.trim()) {
    throw new DomainError('INVALID_INPUT', 'A comment is required when rejecting an approval.');
  }

  const sequelize = getTicketingSequelize();

  return sequelize.transaction(async (transaction) => {
    await Task.findOne({
      where: { id: item.taskId, tenantId: ctx.tenantId },
      lock: transaction.LOCK.UPDATE,
      transaction
    });

    const now = new Date();
    const actionId = randomUUID();
    const newState = input.decision === 'approve' ? 'approved' : 'rejected';

    await approval.update(
      {
        state: newState,
        decidedBy: ctx.actor.id,
        decidedAt: now,
        updatedBy: ctx.actor.id,
        updatedAt: now,
        comment: input.comment ?? null
      },
      { transaction }
    );

    if (input.decision === 'approve') {
      await item.update({ status: 'completed', finishedAt: now, updatedBy: ctx.actor.id }, { transaction });
      await recordActivity({
        tenantId: ctx.tenantId,
        taskId: item.taskId,
        ticketId: item.id,
        type: 'approval_decided',
        changes: { state: { old: 'pending', new: 'approved' }, status: { old: 'pending_approval', new: 'completed' } },
        comment: input.comment ?? null,
        cause: 'direct',
        actionId,
        actorId: ctx.actor.id,
        transaction
      });

      const task = await Task.findOne({ where: { id: item.taskId, tenantId: ctx.tenantId }, transaction });
      if (task?.tenantTaskTemplateId !== null && item.parentId !== null) {
        let currentParentId: number | null = item.parentId;
        while (currentParentId !== null) {
          const parent: Ticket | null = await Ticket.findOne({
            where: { id: currentParentId, tenantId: ctx.tenantId },
            transaction
          });
          if (!parent || !parent.autoComplete || parent.status === 'completed') break;
          const siblings = await Ticket.findAll({ where: { parentId: parent.id, tenantId: ctx.tenantId }, transaction });
          if (!siblings.every((s) => s.status === 'completed')) break;

          const oldStatus = parent.status;
          if (parent.requiresApproval) {
            await parent.update({ status: 'pending_approval', updatedBy: ctx.actor.id }, { transaction });
            await TicketApproval.create(
              { itemId: parent.id, state: 'pending', requestedBy: ctx.actor.id, requestedAt: now },
              { transaction }
            );
            await recordActivity({
              tenantId: ctx.tenantId,
              taskId: item.taskId,
              ticketId: parent.id,
              type: 'status_changed',
              changes: { status: { old: oldStatus, new: 'pending_approval' } },
              cause: 'rollup',
              actionId,
              actorId: ctx.actor.id,
              transaction
            });
            break;
          }

          await parent.update({ status: 'completed', finishedAt: now, updatedBy: ctx.actor.id }, { transaction });
          await recordActivity({
            tenantId: ctx.tenantId,
            taskId: item.taskId,
            ticketId: parent.id,
            type: 'status_changed',
            changes: { status: { old: oldStatus, new: 'completed' } },
            cause: 'rollup',
            actionId,
            actorId: ctx.actor.id,
            transaction
          });
          currentParentId = parent.parentId;
        }
      }
    } else {
      await item.update(
        { status: 'in_progress', autoComplete: false, updatedBy: ctx.actor.id },
        { transaction }
      );
      await recordActivity({
        tenantId: ctx.tenantId,
        taskId: item.taskId,
        ticketId: item.id,
        type: 'approval_decided',
        changes: { state: { old: 'pending', new: 'rejected' }, status: { old: 'pending_approval', new: 'in_progress' } },
        comment: input.comment!,
        cause: 'direct',
        actionId,
        actorId: ctx.actor.id,
        transaction
      });
    }

    return approval;
  });
}

/**
 * Lists pending approvals for the caller's tenant and roles.
 */
export async function listPendingApprovals(
  ctx: TicketingContext,
  filters: { page?: number; pageSize?: number } = {}
): Promise<{ data: Array<{ approval: TicketApproval; ticket: Ticket }>; meta: { page: number; pageSize: number; total: number } }> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));

  const pending = await TicketApproval.findAll({
    where: { state: 'pending' },
    order: [['requestedAt', 'ASC']]
  });

  const ticketIds = pending.map((p) => p.itemId);
  const tickets =
    ticketIds.length === 0
      ? []
      : await Ticket.findAll({
          where: { id: ticketIds, tenantId: ctx.tenantId }
        });

  const ticketById = new Map(tickets.map((t) => [t.id, t]));
  const matched = pending
    .map((a) => ({ approval: a, ticket: ticketById.get(a.itemId) }))
    .filter(
      (pair): pair is { approval: TicketApproval; ticket: Ticket } =>
        Boolean(pair.ticket) && (!pair.ticket!.approverRole || ctx.actor.roles.includes(pair.ticket!.approverRole))
    );

  const start = (page - 1) * pageSize;
  return {
    data: matched.slice(start, start + pageSize),
    meta: { page, pageSize, total: matched.length }
  };
}
