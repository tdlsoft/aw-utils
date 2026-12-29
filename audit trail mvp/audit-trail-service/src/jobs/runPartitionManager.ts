import { sequelize } from '../database/sequelize';
import { ensureUpcomingPartitions } from './partitionManager';

async function main(): Promise<void> {
  const result = await ensureUpcomingPartitions();
  console.log('Ensured monthly partitions:', result.created.join(', '));
}

main()
  .catch((err) => {
    console.error('Partition manager failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await sequelize.close();
  });
