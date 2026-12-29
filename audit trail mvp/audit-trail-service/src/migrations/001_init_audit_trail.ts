import fs from 'fs';
import path from 'path';
import { Sequelize } from 'sequelize';

/**
 * Forward-only Umzug migration executing the partitioned audit_trail DDL.
 */
export async function up({ context: sequelize }: { context: Sequelize }): Promise<void> {
  const sqlPath = path.resolve(__dirname, '../../../migrations/001_init_audit_trail.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  await sequelize.query(sql);
}
