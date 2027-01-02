import { Injectable } from '@nestjs/common';
import {
  decideApproval,
  DecideApprovalInput,
  listPendingApprovals,
  TicketingContext
} from '@aw-utils/ticketing-engine';

@Injectable()
export class ApprovalsService {
  pending(ctx: TicketingContext, filters: { page?: number; pageSize?: number }) {
    return listPendingApprovals(ctx, filters);
  }

  decide(ctx: TicketingContext, id: number, body: DecideApprovalInput) {
    return decideApproval(ctx, id, body);
  }
}
