import { Injectable } from '@nestjs/common';
import {
  approvals,
  bottlenecks,
  overdue,
  taskSummary,
  TicketingContext
} from '@aw-utils/ticketing-engine';

@Injectable()
export class ReportsService {
  taskSummary(ctx: TicketingContext) {
    return taskSummary(ctx);
  }

  bottlenecks(ctx: TicketingContext) {
    return bottlenecks(ctx);
  }

  approvals(ctx: TicketingContext) {
    return approvals(ctx);
  }

  overdue(ctx: TicketingContext, filters: { page?: number; pageSize?: number }) {
    return overdue(ctx, filters);
  }
}
