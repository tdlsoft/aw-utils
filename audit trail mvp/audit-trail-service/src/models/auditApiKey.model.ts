import {
  AutoIncrement,
  Column,
  DataType,
  Default,
  Model,
  PrimaryKey,
  Table,
  Unique,
} from 'sequelize-typescript';

@Table({
  tableName: 'audit_api_keys',
  timestamps: false,
})
export class AuditApiKeyModel extends Model {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.BIGINT, field: 'id' })
  declare id: number;

  @Column({ type: DataType.TEXT, allowNull: false, field: 'name' })
  declare name: string;

  @Unique
  @Column({ type: DataType.TEXT, allowNull: false, field: 'key_hash' })
  declare keyHash: string;

  @Default(true)
  @Column({ type: DataType.BOOLEAN, allowNull: false, field: 'is_active' })
  declare isActive: boolean;

  @Column({ type: DataType.INTEGER, allowNull: true, field: 'rate_limit_per_min' })
  declare rateLimitPerMin: number | null;

  @Default(['write'])
  @Column({ type: DataType.ARRAY(DataType.TEXT), allowNull: false, field: 'scopes' })
  declare scopes: Array<'read' | 'write'>;

  @Column({ type: DataType.ARRAY(DataType.TEXT), allowNull: true, field: 'allowed_service_names' })
  declare allowedServiceNames: string[] | null;

  @Column({ type: DataType.ARRAY(DataType.BIGINT), allowNull: true, field: 'allowed_tenant_ids' })
  declare allowedTenantIds: number[] | null;

  @Default(DataType.NOW)
  @Column({ type: DataType.DATE, allowNull: false, field: 'created_at' })
  declare createdAt: Date;

  @Column({ type: DataType.DATE, allowNull: true, field: 'revoked_at' })
  declare revokedAt: Date | null;
}
