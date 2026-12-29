import { Transaction } from 'sequelize';
import { randomUUID } from 'crypto';
import { DomainError } from '../../errors/domain-error';
import { Ticket, TicketActivity } from '../../models';
import { ActivityCause, ActivityType, TicketingContext } from '../../types';

export interface RecordActivityParams {
  tenantId: number;
  taskId: number;
  ticketId: number;
  type: ActivityType;
  changes?: Record<string, unknown> | null;
  comment?: string | null;
  cause?: ActivityCause;
  actionId: string;
  actorId: number;
  transaction: Transaction;
}

/**
 * Appends an immutable entry to ticket_activity inside the caller's transaction.
 */
export async function recordActivity(params: RecordActivityParams): Promise<TicketActivity> {
  return TicketActivity.create(
    {
      tenantId: params.tenantId,
      taskId: params.taskId,
      ticketId: params.ticketId,
      type: params.type,
      changes: params.changes ?? null,
      comment: params.comment ?? null,
      cause: params.cause ?? 'direct',
      actionId: params.actionId,
      actorId: params.actorId
    },
    { transaction: params.transaction }
  );
}

/**
 * Appends a comment entry to ticket_activity (allowed even on completed tickets).
 */
export async function addComment(
  ctx: TicketingContext,
  ticketId: number,
  input: { comment: string }
): Promise<TicketActivity> {
  if (!input?.comment?.trim()) {
    throw new DomainError('INVALID_INPUT', 'Comment text is required.');
  }

  const ticket = await Ticket.findOne({ where: { id: ticketId, tenantId: ctx.tenantId } });
  if (!ticket) {
    throw new DomainError('NOT_FOUND', `Ticket ${ticketId} not found.`);
  }

  return TicketActivity.create({
    tenantId: ctx.tenantId,
    taskId: ticket.taskId,
    ticketId: ticket.id,
    type: 'comment',
    changes: null,
    comment: input.comment.trim(),
    cause: 'direct',
    actionId: randomUUID(),
    actorId: ctx.actor.id
  });
}

/**
 * Fetches chronological activity entries for a task or specific ticket, optionally filtered by type.
 */
export async function getHistory(
  ctx: TicketingContext,
  query: { taskId?: number; ticketId?: number; type?: ActivityType }
): Promise<TicketActivity[]> {
  if (!query.taskId && !query.ticketId) {
    throw new DomainError('INVALID_INPUT', 'Either taskId or ticketId must be provided.');
  }

  const where: Record<string, unknown> = { tenantId: ctx.tenantId };
  if (query.taskId) where.taskId = query.taskId;
  if (query.ticketId) where.ticketId = query.ticketId;
  if (query.type) where.type = query.type;

  return TicketActivity.findAll({
    where,
    order: [['id', 'ASC']]
  });
}
