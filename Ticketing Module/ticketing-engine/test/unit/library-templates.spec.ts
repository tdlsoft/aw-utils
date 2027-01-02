/**
 * @file library-templates.spec.ts
 * @description Unit tests for createLibraryTemplate and createLibraryTemplates with mocked Sequelize models.
 */

import * as initMod from '../../src/init';
import { TemplateLibrary, TemplateLibraryDependency, TemplateLibraryItem } from '../../src/models';
import {
  createLibraryTemplate,
  createLibraryTemplates
} from '../../src/modules/template-library/template-library.engine';
import { LibraryTemplateInput } from '../../src/types';

const input: LibraryTemplateInput = {
  code: 'T1',
  name: 'Template 1',
  items: [
    { key: 'child', parentKey: 'root', title: 'Child' },
    { key: 'root', title: 'Root' }
  ]
};

describe('Library template creation', () => {
  let createTemplateRow: jest.SpyInstance;
  let createItem: jest.SpyInstance;

  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(initMod, 'getTicketingSequelize').mockReturnValue({
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({})
    } as never);
    jest.spyOn(TemplateLibrary, 'findOne').mockResolvedValue(null);
    createTemplateRow = jest.spyOn(TemplateLibrary, 'create').mockResolvedValue({ id: 1 } as never);
    let nextId = 10;
    createItem = jest.spyOn(TemplateLibraryItem, 'create').mockImplementation((async () => ({ id: nextId++ })) as never);
    jest.spyOn(TemplateLibraryDependency, 'create').mockResolvedValue({} as never);
  });

  it('creates parents before children', async () => {
    await expect(createLibraryTemplate(input)).resolves.toBe(true);
    expect(createItem.mock.calls.map(([row]) => [row.key, row.parentId])).toEqual([
      ['root', null],
      ['child', 10]
    ]);
  });

  it('skips a code that already exists', async () => {
    jest.spyOn(TemplateLibrary, 'findOne').mockResolvedValue({ id: 1 } as never);
    await expect(createLibraryTemplate(input)).resolves.toBe(false);
    expect(createTemplateRow).not.toHaveBeenCalled();
  });

  it('writes nothing when any template in a batch is invalid', async () => {
    const orphan = { ...input, code: 'T2', items: [...input.items, { key: 'x', parentKey: 'missing', title: 'X' }] };
    await expect(createLibraryTemplates([input, orphan])).rejects.toMatchObject({ code: 'INVALID_TEMPLATE' });
    expect(createTemplateRow).not.toHaveBeenCalled();
  });
});
