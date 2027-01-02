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
import { ApprovalState } from '../../types';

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
