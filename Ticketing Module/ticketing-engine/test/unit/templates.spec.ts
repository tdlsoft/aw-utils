/**
 * @file templates.spec.ts
 * @description Scenario-based unit tests for Global Template Library and Tenant Templates.
 * Functions tested: listLibraryTemplates, getLibraryTemplate, adoptTemplate, createTemplate, listTemplates, getTemplate.
 * Strategy: Mocks Sequelize models and getTicketingSequelize() transaction wrapper to verify business rules in isolation.
 */

import { DomainError } from '../../src/errors/domain-error';
import * as initMod from '../../src/init';
import {
  TaskTemplateDependency,
  TemplateLibrary,
  TemplateLibraryDependency,
  TemplateLibraryItem,
  TenantTaskTemplate,
  TenantTaskTemplateItem
} from '../../src/models';
import { getLibraryTemplate, listLibraryTemplates } from '../../src/modules/template-library/template-library.engine';
import {
  adoptTemplate,
  createTemplate,
  getTemplate,
  listTemplates
} from '../../src/modules/tenant-templates/tenant-templates.engine';
import { TicketingContext } from '../../src/types';

const ctx: TicketingContext = { tenantId: 100, actor: { id: 1, roles: ['TENANT_ADMIN'] } };

describe('Template Library & Tenant Templates', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    // Mock Sequelize transaction to execute the callback immediately with a dummy transaction object
    jest.spyOn(initMod, 'getTicketingSequelize').mockReturnValue({
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({})
    } as never);
  });

  // Scenario: Listing active global master templates
  it('listLibraryTemplates returns active global templates', async () => {
    const mockRows = [{ id: 1, code: 'ON-DT', isActive: true }];
    jest.spyOn(TemplateLibrary, 'findAll').mockResolvedValue(mockRows as never);

    const res = await listLibraryTemplates(ctx);
    expect(res).toEqual(mockRows);
  });

  // Scenario: Fetching a missing global template throws 404 NOT_FOUND
  it('getLibraryTemplate throws NOT_FOUND when code does not exist', async () => {
    jest.spyOn(TemplateLibrary, 'findOne').mockResolvedValue(null);

    await expect(getLibraryTemplate(ctx, 'MISSING')).rejects.toThrow(DomainError);
  });

  // Scenario: Adopting a global template copies header, items, and dependencies into tenant tables
  it('adoptTemplate clones global template into tenant_task_templates', async () => {
    jest.spyOn(TemplateLibrary, 'findOne').mockResolvedValue({ id: 10, code: 'ON-DT', name: 'Onboarding' } as never);
    jest.spyOn(TenantTaskTemplate, 'findOne').mockResolvedValue(null);
    jest.spyOn(TenantTaskTemplate, 'create').mockResolvedValue({ id: 50, code: 'ON-DT' } as never);
    jest.spyOn(TemplateLibraryItem, 'findAll').mockResolvedValue([
      { id: 1, parentId: null, key: 'root', title: 'Root', sequence: 0, requiresApproval: false, approverRole: null },
      { id: 2, parentId: 1, key: 'step1', title: 'Step 1', sequence: 1, requiresApproval: true, approverRole: 'MANAGER' }
    ] as never);
    const createItemSpy = jest
      .spyOn(TenantTaskTemplateItem, 'create')
      .mockResolvedValueOnce({ id: 101 } as never)
      .mockResolvedValueOnce({ id: 102 } as never);
    const updateItemSpy = jest.spyOn(TenantTaskTemplateItem, 'update').mockResolvedValue([1] as never);
    jest.spyOn(TemplateLibraryDependency, 'findAll').mockResolvedValue([{ itemId: 2, dependsOnId: 1 }] as never);
    const createDepSpy = jest.spyOn(TaskTemplateDependency, 'create').mockResolvedValue({} as never);

    const adopted = await adoptTemplate(ctx, { libraryCode: 'ON-DT' });
    expect(adopted.id).toBe(50);
    expect(createItemSpy).toHaveBeenCalledTimes(2);
    expect(updateItemSpy).toHaveBeenCalledTimes(1);
    expect(createDepSpy).toHaveBeenCalledWith({ itemId: 102, dependsOnId: 101 }, expect.any(Object));
  });

  // Scenario: Adopting a template with a code that already exists for the tenant fails with INVALID_TEMPLATE
  it('adoptTemplate rejects duplicate tenant template code', async () => {
    jest.spyOn(TemplateLibrary, 'findOne').mockResolvedValue({ id: 10, code: 'ON-DT' } as never);
    jest.spyOn(TenantTaskTemplate, 'findOne').mockResolvedValue({ id: 50, code: 'ON-DT' } as never);

    await expect(adoptTemplate(ctx, { libraryCode: 'ON-DT' })).rejects.toMatchObject({ code: 'INVALID_TEMPLATE' });
  });

  // Scenario: Creating a custom template validates single root and rejects dependency cycles
  it('createTemplate rejects templates without exactly one root item', async () => {
    jest.spyOn(TenantTaskTemplate, 'findOne').mockResolvedValue(null);

    await expect(
      createTemplate(ctx, {
        code: 'CUSTOM-1',
        name: 'Custom',
        items: [
          { key: 'a', parentKey: 'b', title: 'A' },
          { key: 'b', parentKey: 'a', title: 'B' }
        ]
      })
    ).rejects.toMatchObject({ code: 'INVALID_TEMPLATE' });
  });

  // Scenario: Listing and fetching tenant templates by id or code
  it('listTemplates and getTemplate return tenant-scoped records', async () => {
    jest.spyOn(TenantTaskTemplate, 'findAll').mockResolvedValue([{ id: 50, code: 'ON-DT' }] as never);
    jest.spyOn(TenantTaskTemplate, 'findOne').mockResolvedValue({ id: 50, code: 'ON-DT' } as never);
    jest.spyOn(TenantTaskTemplateItem, 'findAll').mockResolvedValue([{ id: 101, key: 'root' }] as never);
    jest.spyOn(TaskTemplateDependency, 'findAll').mockResolvedValue([] as never);

    const list = await listTemplates(ctx);
    const detail = await getTemplate(ctx, 'ON-DT');
    expect(list).toHaveLength(1);
    expect(detail.template.id).toBe(50);
  });
});
