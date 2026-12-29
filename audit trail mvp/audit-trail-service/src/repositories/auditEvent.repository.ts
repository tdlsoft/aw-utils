import { QueryTypes, Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { sequelize as defaultSequelize } from '../database/sequelize';

export interface AuditTrailInsertRow {
  eventUuid: string;
  tenantId: number;
  serviceName: string;
  sourceType: 'UI' | 'API' | 'CONNECTOR' | 'SYSTEM';
  resourceType: string;
  resourceId: string;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  correlationId: string | null;
  occurredAt: string;
}

export interface AuditTrailQueryCriteria {
  tenantId: number;
  resourceType?: string;
  resourceId?: string;
  actorId?: string;
  action?: string;
  serviceName?: string;
  correlationId?: string;
  fromDate?: string;
  toDate?: string;
  pageNumber: number;
  itemsPerPage: number;
}

export interface AuditTrailRow {
  eventUuid: string;
  tenantId: number;
  serviceName: string;
  sourceType: 'UI' | 'API' | 'CONNECTOR' | 'SYSTEM';
  actorId: string | null;
  actorRole: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  correlationId: string | null;
  occurredAt: string;
  createdAt: string;
}

const INSERT_SQL = `
  INSERT INTO audit_trail (
    event_uuid,
    tenant_id,
    service_name,
    source_type,
    resource_type,
    resource_id,
    actor_id,
    actor_role,
    action,
    old_value,
    new_value,
    metadata,
    correlation_id,
    occurred_at
  ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
  ON CONFLICT (event_uuid, occurred_at) DO NOTHING
  RETURNING id
`;

function toParams(row: AuditTrailInsertRow): unknown[] {
  return [
    row.eventUuid,
    row.tenantId,
    row.serviceName,
    row.sourceType,
    row.resourceType,
    row.resourceId,
    row.actorId,
    row.actorRole,
    row.action,
    row.oldValue,
    row.newValue,
    row.metadata,
    row.correlationId,
    row.occurredAt,
  ];
}

export class AuditEventRepository {
  constructor(private readonly db: Sequelize = defaultSequelize) {}

  async ping(): Promise<void> {
    await this.db.authenticate();
  }

  private async insertRow(
    row: AuditTrailInsertRow,
    transaction?: Transaction
  ): Promise<boolean> {
    const inserted = await this.db.query<{ id: string }>(INSERT_SQL, {
      bind: toParams(row),
      type: QueryTypes.SELECT,
      transaction,
    });
    return inserted.length === 0;
  }

  async insertSingle(row: AuditTrailInsertRow): Promise<{ duplicate: boolean }> {
    const duplicate = await this.insertRow(row);
    return { duplicate };
  }

  async insertBatch(
    rows: AuditTrailInsertRow[]
  ): Promise<{ acceptedCount: number; duplicateCount: number }> {
    return this.db.transaction(async (transaction) => {
      let acceptedCount = 0;
      let duplicateCount = 0;

      for (const row of rows) {
        const duplicate = await this.insertRow(row, transaction);
        if (duplicate) {
          duplicateCount += 1;
        } else {
          acceptedCount += 1;
        }
      }

      return { acceptedCount, duplicateCount };
    });
  }

  async query(criteria: AuditTrailQueryCriteria): Promise<{
    events: AuditTrailRow[];
    totalCount: number;
  }> {
    const conditions: string[] = ['tenant_id = $1'];
    const params: unknown[] = [criteria.tenantId];

    const addFilter = (column: string, operator: string, value: unknown) => {
      params.push(value);
      conditions.push(`${column} ${operator} $${params.length}`);
    };

    if (criteria.resourceType) addFilter('resource_type', '=', criteria.resourceType);
    if (criteria.resourceId) addFilter('resource_id', '=', criteria.resourceId);
    if (criteria.actorId) addFilter('actor_id', '=', criteria.actorId);
    if (criteria.action) addFilter('action', '=', criteria.action);
    if (criteria.serviceName) addFilter('service_name', '=', criteria.serviceName);
    if (criteria.correlationId) addFilter('correlation_id', '=', criteria.correlationId);
    if (criteria.fromDate) addFilter('occurred_at', '>=', criteria.fromDate);
    if (criteria.toDate) addFilter('occurred_at', '<=', criteria.toDate);

    const whereClause = conditions.join(' AND ');
    const offset = (criteria.pageNumber - 1) * criteria.itemsPerPage;

    const countSql = `SELECT COUNT(*)::int AS total FROM audit_trail WHERE ${whereClause}`;
    const countRows = await this.db.query<{ total: number }>(countSql, {
      bind: params,
      type: QueryTypes.SELECT,
    });
    const totalCount = countRows[0]?.total ?? 0;

    const dataParams = [...params, criteria.itemsPerPage, offset];
    const dataSql = `
      SELECT
        event_uuid     AS "eventUuid",
        tenant_id      AS "tenantId",
        service_name   AS "serviceName",
        source_type    AS "sourceType",
        actor_id       AS "actorId",
        actor_role     AS "actorRole",
        action,
        resource_type  AS "resourceType",
        resource_id    AS "resourceId",
        old_value      AS "oldValue",
        new_value      AS "newValue",
        metadata,
        correlation_id AS "correlationId",
        occurred_at    AS "occurredAt",
        created_at     AS "createdAt"
      FROM audit_trail
      WHERE ${whereClause}
      ORDER BY occurred_at DESC, id DESC
      LIMIT $${dataParams.length - 1}
      OFFSET $${dataParams.length}
    `;

    const dataRows = await this.db.query<AuditTrailRow>(dataSql, {
      bind: dataParams,
      type: QueryTypes.SELECT,
    });

    return {
      events: dataRows.map((row) => ({
        ...row,
        tenantId: Number(row.tenantId),
      })),
      totalCount,
    };
  }
}
