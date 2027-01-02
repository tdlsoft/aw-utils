import { Transaction } from 'sequelize';
import { AppError } from '../../errors/app-error';
import { getTicketingSequelize } from '../../init';
import { TemplateLibrary, TemplateLibraryDependency, TemplateLibraryItem } from '../../models';
import { LibraryTemplateInput, TemplateItemInput, TicketingContext } from '../../types';
import { assertNoDependencyCycle, DependencyEdge } from '../workflow-rules';

/**
 * Lists all active global master templates from template_library.
 */
export async function listLibraryTemplates(_ctx: TicketingContext): Promise<TemplateLibrary[]> {
  return TemplateLibrary.findAll({
    where: { isActive: true },
    order: [['id', 'ASC']]
  });
}

/**
 * Fetches a single global master template with its nested items and dependencies.
 */
export async function getLibraryTemplate(
  _ctx: TicketingContext,
  code: string
): Promise<{ template: TemplateLibrary; items: TemplateLibraryItem[]; dependencies: TemplateLibraryDependency[] }> {
  const template = await TemplateLibrary.findOne({ where: { code, isActive: true } });
  if (!template) {
    throw new AppError('NOT_FOUND', `Global template '${code}' not found.`);
  }

  const items = await TemplateLibraryItem.findAll({
    where: { templateLibraryId: template.id },
    order: [
      ['sequence', 'ASC'],
      ['id', 'ASC']
    ]
  });

  const itemIds = items.map((i) => i.id);
  const dependencies =
    itemIds.length === 0
      ? []
      : await TemplateLibraryDependency.findAll({
          where: { itemId: itemIds }
        });

  return { template, items, dependencies };
}

/**
 * Creates one global master template. Returns false, changing nothing, if its code already exists.
 */
export async function createLibraryTemplate(input: LibraryTemplateInput, actorId = 1): Promise<boolean> {
  const created = await createLibraryTemplates([input], actorId);
  return created.length === 1;
}

/**
 * Creates global master templates in one transaction, skipping codes that already exist.
 * All inputs are validated before anything is written. Returns the codes that were created.
 */
export async function createLibraryTemplates(inputs: LibraryTemplateInput[], actorId = 1): Promise<string[]> {
  const codes = new Set<string>();
  const prepared = inputs.map((input) => {
    const items = validateTemplate(input);
    if (codes.has(input.code)) {
      throw new AppError('INVALID_TEMPLATE', `Template code '${input.code}' is listed more than once.`);
    }
    codes.add(input.code);
    return { input, items };
  });

  const sequelize = getTicketingSequelize();
  return sequelize.transaction(async (transaction) => {
    const created: string[] = [];
    for (const { input, items } of prepared) {
      const existing = await TemplateLibrary.findOne({ where: { code: input.code }, transaction });
      if (!existing) {
        await insertTemplate(input, items, actorId, transaction);
        created.push(input.code);
      }
    }
    return created;
  });
}

/**
 * Checks one template and returns its items ordered so that every parent precedes its children.
 */
function validateTemplate(input: LibraryTemplateInput): TemplateItemInput[] {
  const fail = (reason: string): never => {
    throw new AppError('INVALID_TEMPLATE', `Template '${input.code}': ${reason}`);
  };

  if (!input.code?.trim() || !input.name?.trim() || !input.items?.length) {
    fail('code, name, and at least one item are required.');
  }

  const indexByKey = new Map(input.items.map((item, index) => [item.key, index]));
  if (indexByKey.size !== input.items.length) {
    fail('item keys must be unique.');
  }

  const ordered = input.items.filter((item) => !item.parentKey);
  if (ordered.length !== 1) {
    fail('exactly one root item (no parentKey) is required.');
  }
  for (let i = 0; i < ordered.length; i++) {
    ordered.push(...input.items.filter((item) => item.parentKey === ordered[i].key));
  }
  if (ordered.length !== input.items.length) {
    fail('every parentKey must lead back to the root item.');
  }

  const edges: DependencyEdge[] = [];
  for (const { itemKey, dependsOnKey } of input.dependencies ?? []) {
    const itemId = indexByKey.get(itemKey);
    const dependsOnId = indexByKey.get(dependsOnKey);
    if (itemId === undefined || dependsOnId === undefined) {
      fail(`dependency '${itemKey}' -> '${dependsOnKey}' refers to an unknown item key.`);
    } else {
      if (edges.some((e) => e.itemId === itemId && e.dependsOnId === dependsOnId)) {
        fail(`dependency '${itemKey}' -> '${dependsOnKey}' is listed more than once.`);
      }
      assertNoDependencyCycle(edges, itemId, dependsOnId);
      edges.push({ itemId, dependsOnId });
    }
  }

  return ordered;
}

async function insertTemplate(
  input: LibraryTemplateInput,
  items: TemplateItemInput[],
  actorId: number,
  transaction: Transaction
): Promise<void> {
  const template = await TemplateLibrary.create(
    { code: input.code, name: input.name, isActive: input.isActive ?? true, createdBy: actorId },
    { transaction }
  );

  const idByKey = new Map<string, number>();
  for (const item of items) {
    const row = await TemplateLibraryItem.create(
      {
        templateLibraryId: template.id,
        parentId: item.parentKey ? idByKey.get(item.parentKey)! : null,
        key: item.key,
        title: item.title,
        sequence: item.sequence ?? 0,
        requiresApproval: item.requiresApproval ?? false,
        approverRole: item.approverRole ?? null,
        createdBy: actorId
      },
      { transaction }
    );
    idByKey.set(item.key, row.id);
  }

  for (const dep of input.dependencies ?? []) {
    await TemplateLibraryDependency.create(
      { itemId: idByKey.get(dep.itemKey)!, dependsOnId: idByKey.get(dep.dependsOnKey)! },
      { transaction }
    );
  }
}
