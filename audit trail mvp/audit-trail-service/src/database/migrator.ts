import path from 'path';
import { Umzug, SequelizeStorage } from 'umzug';
import { createLogger } from '../common/logger';
import { sequelize } from './sequelize';

const logger = createLogger(__filename);

const MIGRATION_ADVISORY_LOCK_ID = 98234101;

export const migrator = new Umzug({
  migrations: {
    glob: path.join(__dirname, '../migrations/*.{ts,js}').replace(/\\/g, '/'),
  },
  context: sequelize,
  storage: new SequelizeStorage({ sequelize }),
  logger: {
    debug: (event) => logger.debug('Umzug', event),
    info: (event) => logger.info('Umzug', event),
    warn: (event) => logger.warn('Umzug', event),
    error: (event) => logger.error('Umzug', event),
  },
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
