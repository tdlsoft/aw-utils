import { getTicketingSequelize } from '../../init';
import { DomainError } from '../../errors/domain-error';
import {
  TaskTemplateDependency,
  TemplateLibrary,
  TemplateLibraryDependency,
  TemplateLibraryItem,
  TenantTaskTemplate,
  TenantTaskTemplateItem
} from '../../models';
import { AdoptTemplateInput, CreateTemplateInput, TicketingContext } from '../../types';
import { assertNoDependencyCycle, DependencyEdge } from '../workflow-rules';

/**
 * Copies a global template from template_library into tenant_task_templates for the caller's tenant.
 */
export async function adoptTemplate(
  ctx: TicketingContext,
  input: AdoptTemplateInput
): Promise<TenantTaskTemplate> {
  const sequelize = getTicketingSequelize();
  return sequelize.transaction(async (transaction) => {
    const library = await TemplateLibrary.findOne({
      where: { code: input.libraryCode, isActive: true },
      transaction
    });
    if (!library) {
      throw new DomainError('NOT_FOUND', `Global template '${input.libraryCode}' not found.`);
    }

    const targetCode = input.customCode ?? library.code;
    const duplicate = await TenantTaskTemplate.findOne({
      where: { tenantId: ctx.tenantId, code: targetCode },
      transaction
    });
    if (duplicate) {
      throw new DomainError('INVALID_TEMPLATE', `Tenant template code '${targetCode}' already exists.`);
    }

    const tenantTemplate = await TenantTaskTemplate.create(
      {
        tenantId: ctx.tenantId,
        templateLibraryId: library.id,
        code: targetCode,
        name: input.customName ?? library.name,
        createdBy: ctx.actor.id
      },
      { transaction }
    );

    const libraryItems = await TemplateLibraryItem.findAll({
      where: { templateLibraryId: library.id },
      order: [['id', 'ASC']],
      transaction
    });

    const libToTenantItemId = new Map<number, number>();
    for (const item of libraryItems) {
      const created = await TenantTaskTemplateItem.create(
        {
          tenantTaskTemplateId: tenantTemplate.id,
          templateLibraryItemId: item.id,
          parentId: null,
          key: item.key,
          title: item.title,
          sequence: item.sequence,
          requiresApproval: item.requiresApproval,
          approverRole: item.approverRole,
          createdBy: ctx.actor.id
        },
        { transaction }
      );
      libToTenantItemId.set(item.id, created.id);
    }

    for (const item of libraryItems) {
      if (item.parentId !== null) {
        const tenantItemId = libToTenantItemId.get(item.id)!;
        const tenantParentId = libToTenantItemId.get(item.parentId) ?? null;
        await TenantTaskTemplateItem.update(
          { parentId: tenantParentId },
          { where: { id: tenantItemId }, transaction }
        );
      }
    }

    const libItemIds = libraryItems.map((i) => i.id);
    if (libItemIds.length > 0) {
      const libDeps = await TemplateLibraryDependency.findAll({
        where: { itemId: libItemIds },
        transaction
      });
      for (const dep of libDeps) {
        const itemId = libToTenantItemId.get(dep.itemId);
        const dependsOnId = libToTenantItemId.get(dep.dependsOnId);
        if (itemId && dependsOnId) {
          await TaskTemplateDependency.create({ itemId, dependsOnId }, { transaction });
        }
      }
    }

    return tenantTemplate;
  });
}

/**
 * Creates a custom tenant-level template (template_library_id = NULL) with DAG cycle validation.
 */
export async function createTemplate(
  ctx: TicketingContext,
  input: CreateTemplateInput
): Promise<TenantTaskTemplate> {
  if (!input.code?.trim() || !input.name?.trim() || !input.items?.length) {
    throw new DomainError('INVALID_TEMPLATE', 'Template code, name, and at least one item are required.');
  }

  const sequelize = getTicketingSequelize();
  return sequelize.transaction(async (transaction) => {
    const existing = await TenantTaskTemplate.findOne({
      where: { tenantId: ctx.tenantId, code: input.code },
      transaction
    });
    if (existing) {
      throw new DomainError('INVALID_TEMPLATE', `Template code '${input.code}' already exists for tenant.`);
    }

    const rootCount = input.items.filter((i) => !i.parentKey).length;
    if (rootCount !== 1) {
      throw new DomainError('INVALID_TEMPLATE', 'Template must contain exactly one root item (parentKey = null).');
    }

    const template = await TenantTaskTemplate.create(
      {
        tenantId: ctx.tenantId,
        templateLibraryId: null,
        code: input.code,
        name: input.name,
        createdBy: ctx.actor.id
      },
      { transaction }
    );

    const keyToId = new Map<string, number>();
    for (const item of input.items) {
      if (keyToId.has(item.key)) {
        throw new DomainError('INVALID_TEMPLATE', `Duplicate item key '${item.key}'.`);
      }
      const created = await TenantTaskTemplateItem.create(
        {
          tenantTaskTemplateId: template.id,
          templateLibraryItemId: null,
          parentId: null,
          key: item.key,
          title: item.title,
          sequence: item.sequence ?? 0,
          requiresApproval: item.requiresApproval ?? false,
          approverRole: item.approverRole ?? null,
          createdBy: ctx.actor.id
        },
        { transaction }
      );
      keyToId.set(item.key, created.id);
    }

    for (const item of input.items) {
      if (item.parentKey) {
        const itemId = keyToId.get(item.key)!;
        const parentId = keyToId.get(item.parentKey);
        if (!parentId) {
          throw new DomainError('INVALID_TEMPLATE', `Unknown parentKey '${item.parentKey}' on '${item.key}'.`);
        }
        await TenantTaskTemplateItem.update({ parentId }, { where: { id: itemId }, transaction });
      }
    }

    const edges: DependencyEdge[] = [];
    for (const dep of input.dependencies ?? []) {
      const itemId = keyToId.get(dep.itemKey);
      const dependsOnId = keyToId.get(dep.dependsOnKey);
      if (!itemId || !dependsOnId) {
        throw new DomainError('INVALID_TEMPLATE', 'Dependency references unknown itemKey.');
      }
      assertNoDependencyCycle(edges, itemId, dependsOnId);
      edges.push({ itemId, dependsOnId });
      await TaskTemplateDependency.create({ itemId, dependsOnId }, { transaction });
    }

    return template;
  });
}

/**
 * Lists all tenant templates for ctx.tenantId.
 */
export async function listTemplates(ctx: TicketingContext): Promise<TenantTaskTemplate[]> {
  return TenantTaskTemplate.findAll({
    where: { tenantId: ctx.tenantId },
    order: [['id', 'ASC']]
  });
}

/**
 * Fetches a tenant template by numeric id or code along with its items and dependencies.
 */
export async function getTemplate(
  ctx: TicketingContext,
  idOrCode: number | string
): Promise<{ template: TenantTaskTemplate; items: TenantTaskTemplateItem[]; dependencies: TaskTemplateDependency[] }> {
  const where =
    typeof idOrCode === 'number'
      ? { tenantId: ctx.tenantId, id: idOrCode }
      : { tenantId: ctx.tenantId, code: idOrCode };

  const template = await TenantTaskTemplate.findOne({ where });
  if (!template) {
    throw new DomainError('NOT_FOUND', `Tenant template '${idOrCode}' not found.`);
  }

  const items = await TenantTaskTemplateItem.findAll({
    where: { tenantTaskTemplateId: template.id },
    order: [
      ['sequence', 'ASC'],
      ['id', 'ASC']
    ]
  });

  const itemIds = items.map((i) => i.id);
  const dependencies =
    itemIds.length === 0 ? [] : await TaskTemplateDependency.findAll({ where: { itemId: itemIds } });

  return { template, items, dependencies };
}
