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
import {
  ActivityCause,
  ActivityType,
  ApprovalState,
  StatusBeforeHold,
  TicketStatus
} from '../types';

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

@Table({ tableName: 'ticket_dependency', timestamps: false, underscored: true })
export class TicketDependency extends Model {
  @PrimaryKey
  @AllowNull(false)
  @Column({ field: 'item_id', type: DataType.BIGINT })
  declare itemId: number;

  @PrimaryKey
  @AllowNull(false)
  @Column({ field: 'depends_on_id', type: DataType.BIGINT })
  declare dependsOnId: number;
}

@Table({ tableName: 'ticket_approval', timestamps: false, underscored: true })
export class TicketApproval extends Model {
  @PrimaryKey
  @AutoIncrement
  @Column(DataType.BIGINT)
  declare id: number;

  @AllowNull(false)
  @Column({ field: 'item_id', type: DataType.BIGINT })
  declare itemId: number;

  @AllowNull(false)
  @Default('pending')
  @Column(DataType.TEXT)
  declare state: ApprovalState;

  @AllowNull(false)
  @Column({ field: 'requested_by', type: DataType.BIGINT })
  declare requestedBy: number;

  @AllowNull(false)
  @Default(() => new Date())
  @Column({ field: 'requested_at', type: DataType.DATE })
  declare requestedAt: Date;

  @AllowNull(true)
  @Column({ field: 'decided_by', type: DataType.BIGINT })
  declare decidedBy: number | null;

  @AllowNull(true)
  @Column({ field: 'decided_at', type: DataType.DATE })
  declare decidedAt: Date | null;

  @AllowNull(true)
  @Column({ field: 'updated_by', type: DataType.BIGINT })
  declare updatedBy: number | null;

  @AllowNull(false)
  @Default(() => new Date())
  @Column({ field: 'updated_at', type: DataType.DATE })
  declare updatedAt: Date;

  @AllowNull(true)
  @Column(DataType.TEXT)
  declare comment: string | null;
}

@Table({ tableName: 'ticket_activity', timestamps: false, underscored: true })
export class TicketActivity extends Model {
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

  @AllowNull(false)
  @Column({ field: 'ticket_id', type: DataType.BIGINT })
  declare ticketId: number;

  @AllowNull(false)
  @Column(DataType.TEXT)
  declare type: ActivityType;

  @AllowNull(true)
  @Column(DataType.JSONB)
  declare changes: Record<string, unknown> | null;

  @AllowNull(true)
  @Column(DataType.TEXT)
  declare comment: string | null;

  @AllowNull(false)
  @Default('direct')
  @Column(DataType.TEXT)
  declare cause: ActivityCause;

  @AllowNull(false)
  @Column({ field: 'action_id', type: DataType.UUID })
  declare actionId: string;

  @AllowNull(false)
  @Column({ field: 'actor_id', type: DataType.BIGINT })
  declare actorId: number;

  @AllowNull(false)
  @Default(() => new Date())
  @Column({ field: 'created_at', type: DataType.DATE })
  declare createdAt: Date;
}
