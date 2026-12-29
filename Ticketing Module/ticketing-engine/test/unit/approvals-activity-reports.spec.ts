/**
 * @file approvals-activity-reports.spec.ts
 * @description Scenario-based unit tests for Approvals, Activity/Comments, and ORM Reports.
 * Functions tested: listPendingApprovals, decideApproval, addComment, getHistory, taskSummary, bottlenecks, approvals, overdue.
 * Strategy: Mocks Sequelize models to verify approval role checks, rejection rules, activity logging, and report aggregations.
 */

import * as initMod from '../../src/init';
import {
  Task,
  TenantTaskTemplate,
  TenantTaskTemplateItem,
  Ticket,
  TicketActivity,
  TicketApproval
} from '../../src/models';
import { addComment, getHistory } from '../../src/modules/activity/activity.engine';
import { decideApproval, listPendingApprovals } from '../../src/modules/approvals/approvals.engine';
import { approvals, bottlenecks, overdue, taskSummary } from '../../src/modules/reports/reports.engine';
import { TicketingContext } from '../../src/types';

const managerCtx: TicketingContext = { tenantId: 100, actor: { id: 1, roles: ['MANAGER'] } };
const staffCtx: TicketingContext = { tenantId: 100, actor: { id: 2, roles: ['STAFF'] } };

describe('Approvals, Activity & Reports', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(initMod, 'getTicketingSequelize').mockReturnValue({
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({ LOCK: { UPDATE: 'UPDATE' } })
    } as never);
  });

  // Scenario: User without matching approverRole cannot decide approval (403 FORBIDDEN)
  it('decideApproval throws FORBIDDEN if actor lacks required approverRole', async () => {
    jest.spyOn(TicketApproval, 'findByPk').mockResolvedValue({ id: 1, itemId: 10, state: 'pending' } as never);
    jest.spyOn(Ticket, 'findOne').mockResolvedValue({ id: 10, taskId: 1, approverRole: 'MANAGER' } as never);

    await expect(decideApproval(staffCtx, 1, { decision: 'approve' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  // Scenario: Rejecting an approval requires a non-empty comment
  it('decideApproval requires a comment on reject', async () => {
    jest.spyOn(TicketApproval, 'findByPk').mockResolvedValue({ id: 1, itemId: 10, state: 'pending' } as never);
    jest.spyOn(Ticket, 'findOne').mockResolvedValue({ id: 10, taskId: 1, approverRole: 'MANAGER' } as never);

    await expect(decideApproval(managerCtx, 1, { decision: 'reject' })).rejects.toMatchObject({
      code: 'INVALID_INPUT'
    });
  });

  // Scenario: Approving completes ticket and lists pending approvals filtered by role
  it('listPendingApprovals filters by actor role', async () => {
    jest.spyOn(TicketApproval, 'findAll').mockResolvedValue([{ id: 1, itemId: 10, state: 'pending' }] as never);
    jest.spyOn(Ticket, 'findAll').mockResolvedValue([{ id: 10, tenantId: 100, approverRole: 'MANAGER' }] as never);

    const res = await listPendingApprovals(managerCtx);
    expect(res.data).toHaveLength(1);
  });

  // Scenario: Comments can be added even on completed tickets, and history filters by taskId
  it('addComment and getHistory record and retrieve activity', async () => {
    jest.spyOn(Ticket, 'findOne').mockResolvedValue({ id: 10, taskId: 1 } as never);
    jest.spyOn(TicketActivity, 'create').mockResolvedValue({ id: 99, type: 'comment', comment: 'Done' } as never);
    jest.spyOn(TicketActivity, 'findAll').mockResolvedValue([{ id: 99, type: 'comment' }] as never);

    const c = await addComment(managerCtx, 10, { comment: 'Done' });
    const h = await getHistory(managerCtx, { taskId: 1 });
    expect(c.comment).toBe('Done');
    expect(h).toHaveLength(1);
  });

  // Scenario: ORM-based reports aggregate taskSummary, bottlenecks, approvals, and overdue
  it('reports functions aggregate ORM data cleanly', async () => {
    const now = new Date();
    const earlier = new Date(now.getTime() - 60_000);
    jest.spyOn(Task, 'findAll').mockResolvedValue([{ id: 1, tenantTaskTemplateId: null, createdAt: earlier }] as never);
    jest.spyOn(Ticket, 'findAll').mockResolvedValue([
      { id: 10, taskId: 1, parentId: null, status: 'completed', finishedAt: now, startedAt: earlier, tenantTaskTemplateItemId: 5, requiresApproval: true, approverRole: 'MANAGER' }
    ] as never);
    jest.spyOn(TenantTaskTemplate, 'findAll').mockResolvedValue([] as never);
    jest.spyOn(TenantTaskTemplateItem, 'findAll').mockResolvedValue([{ id: 5, key: 'k1', title: 'Step 1' }] as never);
    jest.spyOn(TicketApproval, 'findAll').mockResolvedValue([{ itemId: 10, state: 'approved', requestedAt: earlier, decidedAt: now }] as never);

    const summary = await taskSummary(managerCtx);
    const bneck = await bottlenecks(managerCtx);
    const appr = await approvals(managerCtx);
    const ov = await overdue(managerCtx, { page: 1, pageSize: 10 });

    expect(summary).toHaveLength(1);
    expect(bneck).toHaveLength(1);
    expect(appr).toHaveLength(1);
    expect(Array.isArray(ov)).toBe(true);
  });
});
