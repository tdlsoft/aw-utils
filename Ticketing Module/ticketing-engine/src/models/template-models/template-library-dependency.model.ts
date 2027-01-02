import { Table, Column, Model, DataType, PrimaryKey, AllowNull } from 'sequelize-typescript';

@Table({ tableName: 'template_library_dependency', timestamps: false, underscored: true })
export class TemplateLibraryDependency extends Model {
  @PrimaryKey
  @AllowNull(false)
  @Column({ field: 'item_id', type: DataType.BIGINT })
  declare itemId: number;

  @PrimaryKey
  @AllowNull(false)
  @Column({ field: 'depends_on_id', type: DataType.BIGINT })
  declare dependsOnId: number;
}
