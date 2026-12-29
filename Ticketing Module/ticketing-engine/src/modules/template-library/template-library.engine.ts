import { DomainError } from '../../errors/domain-error';
import { TemplateLibrary, TemplateLibraryDependency, TemplateLibraryItem } from '../../models';
import { TicketingContext } from '../../types';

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
    throw new DomainError('NOT_FOUND', `Global template '${code}' not found.`);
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
