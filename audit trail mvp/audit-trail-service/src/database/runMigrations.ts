import { logger } from '../common/logger';
import { runMigrationsWithLock } from './migrator';
import { sequelize } from './sequelize';

async function main(): Promise<void> {
  try {
    await sequelize.authenticate();
    await runMigrationsWithLock();
    logger.info('Umzug migrations completed successfully');
  } finally {
    await sequelize.close();
  }
}

main().catch((err) => {
  logger.error('Migration failed', err);
  process.exit(1);
});
