import { runWithContext } from '@aw-utils/logger';
import { createLogger } from '../common/logger';
import { sequelize } from '../database/sequelize';
import { ensureUpcomingPartitions } from './partitionManager';

const logger = createLogger(__filename);

async function main(): Promise<void> {
  const result = await ensureUpcomingPartitions();
  logger.info('Ensured monthly partitions', { partitions: result.created });
}

runWithContext({ job: 'partitions' }, () =>
  main()
    .catch((err) => {
      logger.error('Partition manager failed', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await sequelize.close();
    })
);
