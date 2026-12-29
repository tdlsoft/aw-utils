import fs from 'fs';
import path from 'path';
import { Sequelize } from 'sequelize';

/**
 * Forward-only Umzug migration creating audit_api_keys table.
 */
export async function up({ context: sequelize }: { context: Sequelize }): Promise<void> {
  const sqlPath = path.resolve(__dirname, '../../../migrations/002_create_audit_api_keys.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  await sequelize.query(sql);
}
