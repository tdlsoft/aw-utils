import {
  Table,
  Column,
  Model,
  DataType,
  PrimaryKey,
  AutoIncrement,
  AllowNull,
  Default
} from 'sequelize-typescript';
import { ActivityCause, ActivityType } from '../../types';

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
