import { Sequelize } from 'sequelize-typescript';
import { Umzug, SequelizeStorage } from 'umzug';
import { upInitialTicketingSchema } from './001_initial_ticketing_schema';

const MIGRATION_ADVISORY_LOCK_KEY = 982451653;

/**
 * Runs forward-only Umzug migrations under a PostgreSQL advisory lock.
 */
export async function runTicketingMigrations(sequelize: Sequelize, schema = 'ticketing'): Promise<void> {
  const queryInterface = sequelize.getQueryInterface();
  // The transaction pins the lock to one connection and releases it on commit or rollback.
  await sequelize.transaction(async (transaction) => {
    await sequelize.query(`SELECT pg_advisory_xact_lock(${MIGRATION_ADVISORY_LOCK_KEY})`, { transaction });
    await sequelize.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    const umzug = new Umzug({
      migrations: [
        {
          name: '001_initial_ticketing_schema',
          up: async () => upInitialTicketingSchema(queryInterface, schema)
        }
      ],
      context: queryInterface,
      storage: new SequelizeStorage({
        sequelize,
        schema,
        tableName: 'ticketing_migrations'
      }),
      logger: undefined
    });
    await umzug.up();
  });
}
