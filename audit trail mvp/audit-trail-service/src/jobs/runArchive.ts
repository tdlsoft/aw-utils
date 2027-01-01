import dotenv from 'dotenv';
import { runWithContext } from '@aw-utils/logger';
import { Sequelize } from 'sequelize-typescript';
import { createLogger } from '../common/logger';
import { archiveExpiredPartitions } from './archiveAuditTrail';

dotenv.config();

const logger = createLogger(__filename);

async function main(): Promise<void> {
  const dbUrl = process.env.ARCHIVE_DATABASE_URL || process.env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error('ARCHIVE_DATABASE_URL or DATABASE_URL is required.');
  }
  const db = new Sequelize(dbUrl, { dialect: 'postgres', logging: false });
  try {
    const result = await archiveExpiredPartitions(db);
    logger.info('Archival job completed', result);
  } finally {
    await db.close();
  }
}

runWithContext({ job: 'archive' }, () =>
  main().catch((err) => {
    logger.error('Archival job failed', err);
    process.exitCode = 1;
  })
);
