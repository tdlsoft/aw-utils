import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { sequelize as defaultSequelize } from '../database/sequelize';

export type ApiKeyScope = 'read' | 'write';

export interface ActiveApiKeyRecord {
  name: string;
  keyHash: string;
  rateLimitPerMin: number | null;
  scopes: ApiKeyScope[];
  allowedServiceNames: string[] | null;
  allowedTenantIds: number[] | null;
}

export class ApiKeyRepository {
  constructor(private readonly db: Sequelize = defaultSequelize) {}

  async findActiveByHash(keyHash: string): Promise<ActiveApiKeyRecord | null> {
    const rows = await this.db.query<ActiveApiKeyRecord>(
      `
      SELECT
        name,
        key_hash AS "keyHash",
        rate_limit_per_min AS "rateLimitPerMin",
        scopes,
        allowed_service_names AS "allowedServiceNames",
        allowed_tenant_ids AS "allowedTenantIds"
      FROM audit_api_keys
      WHERE key_hash = $1 AND is_active = true
      LIMIT 1
      `,
      {
        bind: [keyHash],
        type: QueryTypes.SELECT,
      }
    );

    const row = rows[0];
    if (!row) return null;

    return {
      ...row,
      scopes: Array.isArray(row.scopes) && row.scopes.length > 0 ? row.scopes : ['write'],
      allowedTenantIds: Array.isArray(row.allowedTenantIds)
        ? row.allowedTenantIds.map((id) => Number(id))
        : null,
    };
  }
}
