import {
  Table,
  Column,
  Model,
  DataType,
  PrimaryKey,
  AutoIncrement,
  AllowNull,
  Default,
  CreatedAt,
  UpdatedAt
} from 'sequelize-typescript';

@Table({ tableName: 'tenant_task_template_items', timestamps: true, underscored: true })
export class TenantTaskTemplateItem extends Model {
  @PrimaryKey
  @AutoIncrement
  @Column(DataType.BIGINT)
  declare id: number;

  @AllowNull(false)
  @Column({ field: 'tenant_task_template_id', type: DataType.BIGINT })
  declare tenantTaskTemplateId: number;

  @AllowNull(true)
  @Column({ field: 'template_library_item_id', type: DataType.BIGINT })
  declare templateLibraryItemId: number | null;

  @AllowNull(true)
  @Column({ field: 'parent_id', type: DataType.BIGINT })
  declare parentId: number | null;

  @AllowNull(false)
  @Column(DataType.TEXT)
  declare key: string;

  @AllowNull(false)
  @Column(DataType.TEXT)
  declare title: string;

  @AllowNull(false)
  @Default(0)
  @Column(DataType.INTEGER)
  declare sequence: number;

  @AllowNull(false)
  @Default(false)
  @Column({ field: 'requires_approval', type: DataType.BOOLEAN })
  declare requiresApproval: boolean;

  @AllowNull(true)
  @Column({ field: 'approver_role', type: DataType.TEXT })
  declare approverRole: string | null;

  @AllowNull(false)
  @Column({ field: 'created_by', type: DataType.BIGINT })
  declare createdBy: number;

  @AllowNull(true)
  @Column({ field: 'updated_by', type: DataType.BIGINT })
  declare updatedBy: number | null;

  @CreatedAt
  @Column({ field: 'created_at', type: DataType.DATE })
  declare createdAt: Date;

  @UpdatedAt
  @Column({ field: 'updated_at', type: DataType.DATE })
  declare updatedAt: Date;
}
