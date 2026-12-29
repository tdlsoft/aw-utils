/**
 * @file tasks.spec.ts
 * @description Scenario-based unit tests for Task creation, tree loading, and listing.
 * Functions tested: createTask, getTask, loadTaskTreeInTx, listTasks.
 * Strategy: Mocks Sequelize models & transaction wrapper to verify template cloning, ad-hoc creation, duplicateWarning, and pagination.
 */

import * as initMod from '../../src/init';
import {
  Task,
  TaskTemplateDependency,
  TenantTaskTemplate,
  TenantTaskTemplateItem,
  Ticket,
  TicketActivity,
  TicketDependency
} from '../../src/models';
import { createTask, getTask, listTasks } from '../../src/modules/tasks/tasks.engine';
import { TicketingContext } from '../../src/types';

const ctx: TicketingContext = { tenantId: 100, actor: { id: 1, roles: ['TENANT_ADMIN'] } };

describe('Tasks Engine', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(initMod, 'getTicketingSequelize').mockReturnValue({
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({})
    } as never);
  });

  // Scenario: Missing subjectType or title/templateCode throws INVALID_INPUT
  it('createTask rejects missing subjectType or missing templateCode/title', async () => {
    await expect(createTask(ctx, { subjectType: '', subjectId: 'C-1', title: 'Test' })).rejects.toMatchObject({
      code: 'INVALID_INPUT'
    });
    await expect(createTask(ctx, { subjectType: 'customer', subjectId: 'C-1' })).rejects.toMatchObject({
      code: 'INVALID_INPUT'
    });
  });

  // Scenario: Creating a template-based task when an active task already exists sets duplicateWarning = true
  it('createTask clones template items top-down and sets duplicateWarning when active task exists', async () => {
    jest.spyOn(TenantTaskTemplate, 'findOne').mockResolvedValue({ id: 1, code: 'ON-DT' } as never);
    jest.spyOn(Task, 'findAll').mockResolvedValue([{ id: 9 }] as never);
    jest.spyOn(Ticket, 'findOne').mockResolvedValue({ id: 90, status: 'in_progress' } as never);
    jest.spyOn(Task, 'create').mockResolvedValue({ id: 10, tenantId: 100, tenantTaskTemplateId: 1, subjectType: 'customer', subjectId: 'C-1' } as never);
    jest.spyOn(TenantTaskTemplateItem, 'findAll').mockResolvedValue([
      { id: 1, parentId: null, title: 'Root', sequence: 0, requiresApproval: false, approverRole: null },
      { id: 2, parentId: 1, title: 'Child', sequence: 1, requiresApproval: false, approverRole: null }
    ] as never);
    jest
      .spyOn(Ticket, 'create')
      .mockResolvedValueOnce({ id: 100, parentId: null, title: 'Root', sequence: 0, status: 'new', requiresApproval: false, approverRole: null, metadata: {}, autoComplete: true } as never)
      .mockResolvedValueOnce({ id: 101, parentId: 100, title: 'Child', sequence: 1, status: 'new', requiresApproval: false, approverRole: null, metadata: {}, autoComplete: true } as never);
    jest.spyOn(TicketActivity, 'create').mockResolvedValue({} as never);
    jest.spyOn(TaskTemplateDependency, 'findAll').mockResolvedValue([] as never);
    jest.spyOn(Task, 'findOne').mockResolvedValue({ id: 10, tenantId: 100, tenantTaskTemplateId: 1, subjectType: 'customer', subjectId: 'C-1' } as never);
    jest.spyOn(Ticket, 'findAll').mockResolvedValue([
      { id: 100, parentId: null, title: 'Root', sequence: 0, status: 'new', requiresApproval: false, approverRole: null, assigneeId: null, dueAt: null, metadata: {}, statusBeforeHold: null, holdSourceId: null, autoComplete: true },
      { id: 101, parentId: 100, title: 'Child', sequence: 1, status: 'new', requiresApproval: false, approverRole: null, assigneeId: null, dueAt: null, metadata: {}, statusBeforeHold: null, holdSourceId: null, autoComplete: true }
    ] as never);
    jest.spyOn(TicketDependency, 'findAll').mockResolvedValue([] as never);

    const res = await createTask(ctx, { subjectType: 'customer', subjectId: 'C-1', templateCode: 'ON-DT' });
    expect(res.duplicateWarning).toBe(true);
    expect(res.tree.progress.totalLeafCount).toBe(1);
  });

  // Scenario: Creating an ad-hoc task without templateCode sets autoComplete = false
  it('createTask creates an ad-hoc task with a single root ticket', async () => {
    jest.spyOn(Task, 'create').mockResolvedValue({ id: 11, tenantId: 100, tenantTaskTemplateId: null, subjectType: 'customer', subjectId: 'C-2' } as never);
    const ticketCreateSpy = jest.spyOn(Ticket, 'create').mockResolvedValue({ id: 200, parentId: null, title: 'Ad-hoc', sequence: 0, status: 'new', requiresApproval: false, approverRole: null, metadata: {}, autoComplete: false } as never);
    jest.spyOn(TicketActivity, 'create').mockResolvedValue({} as never);
    jest.spyOn(Task, 'findOne').mockResolvedValue({ id: 11, tenantId: 100, tenantTaskTemplateId: null, subjectType: 'customer', subjectId: 'C-2' } as never);
    jest.spyOn(Ticket, 'findAll').mockResolvedValue([
      { id: 200, parentId: null, title: 'Ad-hoc', sequence: 0, status: 'new', requiresApproval: false, approverRole: null, assigneeId: null, dueAt: null, metadata: {}, statusBeforeHold: null, holdSourceId: null, autoComplete: false }
    ] as never);
    jest.spyOn(TicketDependency, 'findAll').mockResolvedValue([] as never);

    const res = await createTask(ctx, { subjectType: 'customer', subjectId: 'C-2', title: 'Ad-hoc' });
    expect(ticketCreateSpy).toHaveBeenCalledWith(expect.objectContaining({ autoComplete: false }), expect.any(Object));
    expect(res.duplicateWarning).toBe(false);
  });

  // Scenario: getTask throws NOT_FOUND for unknown taskId and listTasks clamps pageSize to 100
  it('getTask throws NOT_FOUND when missing and listTasks clamps pageSize to 100', async () => {
    jest.spyOn(Task, 'findOne').mockResolvedValue(null);
    await expect(getTask(ctx, 999)).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const findAndCountSpy = jest.spyOn(Task, 'findAndCountAll').mockResolvedValue({ rows: [], count: 0 } as never);
    const list = await listTasks(ctx, { page: 1, pageSize: 500 });
    expect(list.meta.pageSize).toBe(100);
    expect(findAndCountSpy).toHaveBeenCalledWith(expect.objectContaining({ limit: 100 }));
  });
});
