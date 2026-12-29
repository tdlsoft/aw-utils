import dotenv from 'dotenv';
import { Sequelize } from 'sequelize-typescript';
import { archiveExpiredPartitions } from './archiveAuditTrail';

dotenv.config();

async function main(): Promise<void> {
  const dbUrl = process.env.ARCHIVE_DATABASE_URL || process.env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error('ARCHIVE_DATABASE_URL or DATABASE_URL is required.');
  }
  const db = new Sequelize(dbUrl, { dialect: 'postgres', logging: false });
  try {
    const result = await archiveExpiredPartitions(db);
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Archival job failed:', err);
  process.exit(1);
});
