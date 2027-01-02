import {
  Table,
  Column,
  Model,
  DataType,
  PrimaryKey,
  AutoIncrement,
  AllowNull,
  CreatedAt,
  UpdatedAt
} from 'sequelize-typescript';

@Table({ tableName: 'task', timestamps: true, underscored: true })
export class Task extends Model {
  @PrimaryKey
  @AutoIncrement
  @Column(DataType.BIGINT)
  declare id: number;

  @AllowNull(false)
  @Column({ field: 'tenant_id', type: DataType.BIGINT })
  declare tenantId: number;

  @AllowNull(true)
  @Column({ field: 'tenant_task_template_id', type: DataType.BIGINT })
  declare tenantTaskTemplateId: number | null;

  @AllowNull(false)
  @Column({ field: 'subject_type', type: DataType.TEXT })
  declare subjectType: string;

  @AllowNull(false)
  @Column({ field: 'subject_id', type: DataType.TEXT })
  declare subjectId: string;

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
