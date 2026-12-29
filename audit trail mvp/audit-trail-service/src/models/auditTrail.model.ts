import {
  AutoIncrement,
  Column,
  DataType,
  Default,
  Model,
  PrimaryKey,
  Table,
} from 'sequelize-typescript';

@Table({
  tableName: 'audit_trail',
  timestamps: false,
})
export class AuditTrailModel extends Model {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.BIGINT, field: 'id' })
  declare id: number;

  @Column({ type: DataType.UUID, allowNull: false, field: 'event_uuid' })
  declare eventUuid: string;

  @Column({ type: DataType.BIGINT, allowNull: false, field: 'tenant_id' })
  declare tenantId: number;

  @Column({ type: DataType.TEXT, allowNull: false, field: 'service_name' })
  declare serviceName: string;

  @Column({ type: DataType.TEXT, allowNull: false, field: 'source_type' })
  declare sourceType: 'UI' | 'API' | 'CONNECTOR' | 'SYSTEM';

  @Column({ type: DataType.TEXT, allowNull: false, field: 'resource_type' })
  declare resourceType: string;

  @Column({ type: DataType.TEXT, allowNull: false, field: 'resource_id' })
  declare resourceId: string;

  @Column({ type: DataType.TEXT, allowNull: true, field: 'actor_id' })
  declare actorId: string | null;

  @Column({ type: DataType.TEXT, allowNull: true, field: 'actor_role' })
  declare actorRole: string | null;

  @Column({ type: DataType.TEXT, allowNull: false, field: 'action' })
  declare action: string;

  @Column({ type: DataType.JSONB, allowNull: true, field: 'old_value' })
  declare oldValue: Record<string, unknown> | null;

  @Column({ type: DataType.JSONB, allowNull: true, field: 'new_value' })
  declare newValue: Record<string, unknown> | null;

  @Default({})
  @Column({ type: DataType.JSONB, allowNull: false, field: 'metadata' })
  declare metadata: Record<string, unknown>;

  @Column({ type: DataType.TEXT, allowNull: true, field: 'correlation_id' })
  declare correlationId: string | null;

  @PrimaryKey
  @Column({ type: DataType.DATE, allowNull: false, field: 'occurred_at' })
  declare occurredAt: Date;

  @Default(DataType.NOW)
  @Column({ type: DataType.DATE, allowNull: false, field: 'created_at' })
  declare createdAt: Date;
}
