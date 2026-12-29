import { addOptions, Sequelize } from 'sequelize-typescript';
import {
  TaskTemplateDependency,
  TemplateLibrary,
  TemplateLibraryDependency,
  TemplateLibraryItem,
  TenantTaskTemplate,
  TenantTaskTemplateItem
} from './template-models';
import {
  Task,
  Ticket,
  TicketActivity,
  TicketApproval,
  TicketDependency
} from './runtime-models';

export const ALL_TICKETING_MODELS = [
  TemplateLibrary,
  TemplateLibraryItem,
  TemplateLibraryDependency,
  TenantTaskTemplate,
  TenantTaskTemplateItem,
  TaskTemplateDependency,
  Task,
  Ticket,
  TicketDependency,
  TicketApproval,
  TicketActivity
];

/**
 * Registers all 11 ticketing models on the host Sequelize instance under the target schema.
 */
export function registerModels(sequelize: Sequelize, schema: string): void {
  for (const model of ALL_TICKETING_MODELS) {
    addOptions(model.prototype, { schema });
  }
  sequelize.addModels(ALL_TICKETING_MODELS);
}

export * from './template-models';
export * from './runtime-models';
