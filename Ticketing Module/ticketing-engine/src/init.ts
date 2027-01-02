import { Sequelize } from 'sequelize-typescript';
import { Transaction } from 'sequelize';
import { runTicketingMigrations } from './migrations/migrator';
import { registerModels, Task } from './models';

export interface InitTicketingOptions {
  sequelize: Sequelize;
  schema?: string;
  /** Apply pending migrations during init (default: true). The database user needs rights to create schemas and tables. */
  runMigrations?: boolean;
}

let activeSequelize: Sequelize | null = null;
let activeSchema = 'ticketing';

/**
 * Initializes @aw-utils/ticketing-engine with the host application's Sequelize instance.
 * The host retains full ownership of the connection pool and graceful shutdown.
 */
export async function initTicketing(options: InitTicketingOptions): Promise<void> {
  if (!options?.sequelize) {
    throw new Error('initTicketing requires a Sequelize instance from the host application.');
  }
  activeSchema = options.schema ?? 'ticketing';
  activeSequelize = options.sequelize;
  registerModels(activeSequelize, activeSchema);
  if (options.runMigrations ?? true) {
    await runTicketingMigrations(activeSequelize, activeSchema);
  }
}

/**
 * Returns the initialized Sequelize instance or throws if initTicketing has not been called.
 */
export function getTicketingSequelize(): Sequelize {
  if (!activeSequelize) {
    throw new Error('@aw-utils/ticketing-engine is not initialized. Call initTicketing({ sequelize }) at startup.');
  }
  return activeSequelize;
}

/**
 * Returns the configured PostgreSQL schema name (default: 'ticketing').
 */
export function getTicketingSchema(): string {
  return activeSchema;
}

/**
 * Runs a callback inside an ACID transaction after acquiring a FOR UPDATE lock on the task row.
 */
export async function withTaskLock<T>(
  taskId: number,
  tenantId: number,
  fn: (transaction: Transaction) => Promise<T>
): Promise<T> {
  const sequelize = getTicketingSequelize();
  return sequelize.transaction(async (transaction) => {
    const task = await Task.findOne({
      where: { id: taskId, tenantId },
      lock: transaction.LOCK.UPDATE,
      transaction
    });
    if (!task) {
      throw new Error(`TASK_NOT_FOUND:${taskId}`);
    }
    return fn(transaction);
  });
}
