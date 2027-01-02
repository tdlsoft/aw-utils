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
import { StatusBeforeHold, TicketStatus } from '../../types';

@Table({ tableName: 'ticket', timestamps: true, underscored: true })
export class Ticket extends Model {
  @PrimaryKey
  @AutoIncrement
  @Column(DataType.BIGINT)
  declare id: number;

  @AllowNull(false)
  @Column({ field: 'tenant_id', type: DataType.BIGINT })
  declare tenantId: number;

  @AllowNull(false)
  @Column({ field: 'task_id', type: DataType.BIGINT })
  declare taskId: number;

  @AllowNull(true)
  @Column({ field: 'tenant_task_template_item_id', type: DataType.BIGINT })
  declare tenantTaskTemplateItemId: number | null;

  @AllowNull(true)
  @Column({ field: 'parent_id', type: DataType.BIGINT })
  declare parentId: number | null;

  @AllowNull(false)
  @Column(DataType.TEXT)
  declare title: string;

  @AllowNull(false)
  @Default(0)
  @Column(DataType.INTEGER)
  declare sequence: number;

  @AllowNull(false)
  @Default('new')
  @Column(DataType.TEXT)
  declare status: TicketStatus;

  @AllowNull(false)
  @Default(false)
  @Column({ field: 'requires_approval', type: DataType.BOOLEAN })
  declare requiresApproval: boolean;

  @AllowNull(true)
  @Column({ field: 'approver_role', type: DataType.TEXT })
  declare approverRole: string | null;

  @AllowNull(true)
  @Column({ field: 'assignee_id', type: DataType.BIGINT })
  declare assigneeId: number | null;

  @AllowNull(true)
  @Column({ field: 'due_at', type: DataType.DATE })
  declare dueAt: Date | null;

  @AllowNull(false)
  @Default({})
  @Column(DataType.JSONB)
  declare metadata: Record<string, unknown>;

  @AllowNull(true)
  @Column({ field: 'status_before_hold', type: DataType.TEXT })
  declare statusBeforeHold: StatusBeforeHold | null;

  @AllowNull(true)
  @Column({ field: 'hold_source_id', type: DataType.BIGINT })
  declare holdSourceId: number | null;

  @AllowNull(false)
  @Default(true)
  @Column({ field: 'auto_complete', type: DataType.BOOLEAN })
  declare autoComplete: boolean;

  @AllowNull(true)
  @Column({ field: 'started_at', type: DataType.DATE })
  declare startedAt: Date | null;

  @AllowNull(true)
  @Column({ field: 'finished_at', type: DataType.DATE })
  declare finishedAt: Date | null;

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
