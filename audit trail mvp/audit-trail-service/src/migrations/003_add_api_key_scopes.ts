import fs from 'fs';
import path from 'path';
import { Sequelize } from 'sequelize';

/**
 * Forward-only Umzug migration adding scopes, allowed_service_names, and allowed_tenant_ids to audit_api_keys.
 */
export async function up({ context: sequelize }: { context: Sequelize }): Promise<void> {
  const sqlPath = path.resolve(__dirname, '../../../migrations/003_add_api_key_scopes.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  await sequelize.query(sql);
}
