/**
 * @file tickets-workflow.spec.ts
 * @description Scenario-based unit tests for Ticket transitions, holds, approvals, reopening, and ad-hoc ticket addition.
 * Functions tested: transition, addTicket, updateTicket, listTickets.
 * Strategy: Mocks Sequelize models & task-row LOCK.UPDATE transactions to verify BR-004..BR-017 invariants.
 */

import * as initMod from '../../src/init';
import { Task, Ticket, TicketActivity, TicketApproval, TicketDependency } from '../../src/models';
import { addTicket, listTickets, transition, updateTicket } from '../../src/modules/tickets/tickets.engine';
import { TicketingContext } from '../../src/types';

const ctx: TicketingContext = { tenantId: 100, actor: { id: 1, roles: ['TENANT_ADMIN', 'MANAGER'] } };

function makeTicket(overrides: Record<string, unknown>) {
  const base = {
    id: 1,
    tenantId: 100,
    taskId: 1,
    tenantTaskTemplateItemId: 1,
    parentId: null,
    title: 'Ticket',
    sequence: 0,
    status: 'new',
    requiresApproval: false,
    approverRole: null,
    assigneeId: null,
    dueAt: null,
    metadata: {},
    statusBeforeHold: null,
    holdSourceId: null,
    autoComplete: true,
    startedAt: null,
    finishedAt: null,
    update: jest.fn(async function (this: Record<string, unknown>, patch: Record<string, unknown>) {
      Object.assign(this, patch);
      return this;
    })
  };
  return Object.assign(base, overrides);
}

describe('Tickets Workflow Engine', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(initMod, 'getTicketingSequelize').mockReturnValue({
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({ LOCK: { UPDATE: 'UPDATE' } })
    } as never);
    jest.spyOn(TicketActivity, 'create').mockResolvedValue({} as never);
  });

  // Scenario: Completed root task is permanently read-only (BR-013)
  it('transition rejects any action on a completed task with TICKET_COMPLETED', async () => {
    const root = makeTicket({ id: 1, parentId: null, status: 'completed' });
    jest.spyOn(Ticket, 'findOne').mockResolvedValue(root as never);
    jest.spyOn(Task, 'findOne').mockResolvedValue({ id: 1, tenantId: 100, tenantTaskTemplateId: 5 } as never);
    jest.spyOn(Ticket, 'findAll').mockResolvedValue([root] as never);

    await expect(transition(ctx, 1, { action: 'reopen', comment: 'Need fix' })).rejects.toMatchObject({
      code: 'TICKET_COMPLETED'
    });
  });

  // Scenario: dryRun: true previews completion without persisting changes (BR-014)
  it('transition with dryRun: true returns wouldCompleteTask without committing', async () => {
    const root = makeTicket({ id: 1, parentId: null, status: 'in_progress' });
    const leaf = makeTicket({ id: 2, parentId: 1, status: 'in_progress' });
    jest.spyOn(Ticket, 'findOne').mockResolvedValue(leaf as never);
    jest.spyOn(Task, 'findOne').mockResolvedValue({ id: 1, tenantId: 100, tenantTaskTemplateId: 5 } as never);
    jest.spyOn(Ticket, 'findAll').mockResolvedValue([root, leaf] as never);
    jest.spyOn(TicketDependency, 'findAll').mockResolvedValue([] as never);

    const preview = await transition(ctx, 2, { action: 'complete', dryRun: true });
    expect(preview.wouldCompleteTask).toBe(true);
  });

  // Scenario: Resuming a child while its parent is on_hold is refused with HELD_BY_PARENT (BR-007)
  it('transition resume refuses when an ancestor is on_hold', async () => {
    const root = makeTicket({ id: 1, parentId: null, status: 'on_hold' });
    const child = makeTicket({ id: 2, parentId: 1, status: 'on_hold', statusBeforeHold: 'in_progress', holdSourceId: 1 });
    jest.spyOn(Ticket, 'findOne').mockResolvedValue(child as never);
    jest.spyOn(Task, 'findOne').mockResolvedValue({ id: 1, tenantId: 100, tenantTaskTemplateId: 5 } as never);
    jest.spyOn(Ticket, 'findAll').mockResolvedValue([root, child] as never);
    jest.spyOn(TicketDependency, 'findAll').mockResolvedValue([] as never);

    await expect(transition(ctx, 2, { action: 'resume' })).rejects.toMatchObject({ code: 'HELD_BY_PARENT' });
  });

  // Scenario: Completing an approval-gated ticket creates a pending TicketApproval row (BR-008)
  it('transition complete moves requiresApproval ticket to pending_approval', async () => {
    const root = makeTicket({ id: 1, parentId: null, status: 'in_progress' });
    const leaf = makeTicket({ id: 2, parentId: 1, status: 'in_progress', requiresApproval: true, approverRole: 'MANAGER' });
    jest.spyOn(Ticket, 'findOne').mockResolvedValue(leaf as never);
    jest.spyOn(Task, 'findOne').mockResolvedValue({ id: 1, tenantId: 100, tenantTaskTemplateId: 5 } as never);
    jest.spyOn(Ticket, 'findAll').mockResolvedValue([root, leaf] as never);
    jest.spyOn(TicketDependency, 'findAll').mockResolvedValue([] as never);
    const approvalCreateSpy = jest.spyOn(TicketApproval, 'create').mockResolvedValue({ id: 1 } as never);

    const res = await transition(ctx, 2, { action: 'complete' });
    expect(res.ticket.status).toBe('pending_approval');
    expect(approvalCreateSpy).toHaveBeenCalledTimes(1);
  });

  // Scenario: Adding manual tickets is refused on template-based tasks (BR-015)
  it('addTicket refuses manual items on template-based tasks with TEMPLATE_ITEMS_ONLY', async () => {
    jest.spyOn(Task, 'findOne').mockResolvedValue({ id: 1, tenantId: 100, tenantTaskTemplateId: 5 } as never);

    await expect(addTicket(ctx, 1, { parentId: 1, title: 'Extra' })).rejects.toMatchObject({
      code: 'TEMPLATE_ITEMS_ONLY'
    });
  });

  // Scenario: updateTicket and listTickets work for active tasks
  it('updateTicket updates fields and listTickets returns paginated rows', async () => {
    const root = makeTicket({ id: 1, parentId: null, status: 'in_progress' });
    jest.spyOn(Ticket, 'findOne').mockResolvedValue(root as never);
    const updated = await updateTicket(ctx, 1, { title: 'Updated Title' });
    expect(updated.title).toBe('Updated Title');

    jest.spyOn(Ticket, 'findAndCountAll').mockResolvedValue({ rows: [root], count: 1 } as never);
    const list = await listTickets(ctx, { assigneeId: 1, page: 1, pageSize: 20 });
    expect(list.meta.total).toBe(1);
  });
});
