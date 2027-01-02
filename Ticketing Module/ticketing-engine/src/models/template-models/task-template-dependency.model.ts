import { Table, Column, Model, DataType, PrimaryKey, AllowNull } from 'sequelize-typescript';

@Table({ tableName: 'task_template_dependency', timestamps: false, underscored: true })
export class TaskTemplateDependency extends Model {
  @PrimaryKey
  @AllowNull(false)
  @Column({ field: 'item_id', type: DataType.BIGINT })
  declare itemId: number;

  @PrimaryKey
  @AllowNull(false)
  @Column({ field: 'depends_on_id', type: DataType.BIGINT })
  declare dependsOnId: number;
}
