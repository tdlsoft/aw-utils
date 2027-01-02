import { join } from 'path';
import { readCatalogue } from '../src/database/catalogue-reader';
import { readFileSync } from 'fs';

describe('readCatalogue', () => {
  const file = join(__dirname, '../seeds/data/SKJ_Service_Task_Catalogue_DirectTax.xlsx');

  it('builds the same first 3 templates as the reference JSON', async () => {
    const templates = await readCatalogue(file);
    expect(templates).toHaveLength(10);
    const normalise = (list: typeof templates) =>
      list.map((t) => ({
        code: t.code,
        name: t.name,
        items: t.items.map((i) => [i.key, i.parentKey ?? null, i.title, i.sequence, !!i.requiresApproval, i.approverRole ?? null])
      }));
    const expected = JSON.parse(readFileSync(join(__dirname, '../seeds/dt-first-3-templates.json'), 'utf-8'));
    expect(normalise(templates.slice(0, 3))).toEqual(normalise(expected));
  });

  it('reads approver role and dependencies from the optional columns', async () => {
    const [template] = await readCatalogue(join(__dirname, 'fixtures/optional-columns.csv'));
    expect(template.items.map((i) => [i.key, i.requiresApproval ?? false, i.approverRole ?? null])).toEqual([
      ['SAMPLE', false, null],
      ['SAMPLE.T1', false, null],
      ['SAMPLE.T2', true, 'MANAGER']
    ]);
    expect(template.dependencies).toEqual([{ itemKey: 'SAMPLE.T2', dependsOnKey: 'SAMPLE.T1' }]);
  });
});
