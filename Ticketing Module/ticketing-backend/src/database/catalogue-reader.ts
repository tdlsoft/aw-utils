import { Workbook } from 'exceljs';
import { LibraryTemplateInput } from '@aw-utils/ticketing-engine';

const COLUMNS = ['Service ID', 'Service', 'Task ID', 'Task', 'Sub-task ID', 'Sub-task', 'Control point / reminder'];

/**
 * Reads a service task catalogue (.xlsx or .csv) into library templates:
 * one template per service, with its tasks as children and sub-tasks below them.
 * A row whose control point is exactly "Approval" needs approval on its sub-task (or on its task,
 * if it has no sub-task), by the optional "Approver role" column, else PARTNER.
 * The optional "Depends on" column lists the IDs, comma-separated, that must be done first.
 */
export async function readCatalogue(file: string): Promise<LibraryTemplateInput[]> {
  const workbook = new Workbook();
  if (file.toLowerCase().endsWith('.csv')) {
    // Keep every cell as text; the default parser turns some values into numbers or dates.
    await workbook.csv.readFile(file, { map: (value) => value });
  } else {
    await workbook.xlsx.readFile(file);
  }

  const templates = new Map<string, LibraryTemplateInput>();
  for (const sheet of workbook.worksheets) {
    const columnByName = new Map<string, number>();
    sheet.getRow(1).eachCell((cell, column) => {
      columnByName.set(cell.text.replace(/^\uFEFF/, '').trim(), column);
    });
    const missing = COLUMNS.filter((name) => !columnByName.has(name));
    if (missing.length > 0) {
      throw new Error(`Sheet '${sheet.name}' in ${file} is missing columns: ${missing.join(', ')}`);
    }

    let serviceId = '';
    let taskId = '';
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const read = (name: string): string => {
        const column = columnByName.get(name);
        return column ? row.getCell(column).text.trim() : '';
      };

      // IDs and names are filled only where a group starts, so carry the IDs down.
      serviceId = read('Service ID') || serviceId;
      taskId = read('Task ID') || taskId;

      let template = templates.get(serviceId);
      if (!template) {
        const name = read('Service');
        template = { code: serviceId, name, items: [{ key: serviceId, title: name, sequence: 0 }] };
        templates.set(serviceId, template);
      }
      const { items } = template;
      const nextSequence = (parentKey: string): number =>
        items.filter((item) => item.parentKey === parentKey).length + 1;

      const subTaskId = read('Sub-task ID');
      const needsApproval = read('Control point / reminder') === 'Approval';
      const approval = {
        requiresApproval: needsApproval,
        approverRole: needsApproval ? read('Approver role') || 'PARTNER' : null
      };

      if (!items.some((item) => item.key === taskId)) {
        items.push({
          key: taskId,
          parentKey: serviceId,
          title: read('Task'),
          sequence: nextSequence(serviceId),
          ...(subTaskId ? {} : approval)
        });
      }
      if (subTaskId) {
        items.push({
          key: subTaskId,
          parentKey: taskId,
          title: read('Sub-task'),
          sequence: nextSequence(taskId),
          ...approval
        });
      }

      for (const dependsOnKey of read('Depends on').split(',').map((id) => id.trim()).filter(Boolean)) {
        (template.dependencies ??= []).push({ itemKey: subTaskId || taskId, dependsOnKey });
      }
    });
  }
  return [...templates.values()];
}
