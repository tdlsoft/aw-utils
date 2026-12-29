import path from 'path';
import { Umzug, SequelizeStorage } from 'umzug';
import { sequelize } from './sequelize';

const MIGRATION_ADVISORY_LOCK_ID = 98234101;

export const migrator = new Umzug({
  migrations: {
    glob: path.join(__dirname, '../migrations/*.{ts,js}').replace(/\\/g, '/'),
  },
  context: sequelize,
  storage: new SequelizeStorage({ sequelize }),
  logger: console,
});

/**
 * Runs forward-only Umzug migrations under a PostgreSQL advisory lock
 * so concurrent deployments never race on schema changes.
 */
export async function runMigrationsWithLock(): Promise<void> {
  await sequelize.query(`SELECT pg_advisory_lock(${MIGRATION_ADVISORY_LOCK_ID})`);
  try {
    await migrator.up();
  } finally {
    await sequelize.query(`SELECT pg_advisory_unlock(${MIGRATION_ADVISORY_LOCK_ID})`);
  }
}
