import { Injectable } from '@nestjs/common';
import {
  addComment,
  addTicket,
  AddTicketInput,
  listTickets,
  TicketingContext,
  TicketStatus,
  transition,
  TransitionInput,
  updateTicket,
  UpdateTicketInput
} from '@aw-utils/ticketing-engine';

@Injectable()
export class TicketsService {
  add(ctx: TicketingContext, taskId: number, body: AddTicketInput) {
    return addTicket(ctx, taskId, body);
  }

  update(ctx: TicketingContext, id: number, body: UpdateTicketInput) {
    return updateTicket(ctx, id, body);
  }

  transition(ctx: TicketingContext, id: number, body: TransitionInput) {
    return transition(ctx, id, body);
  }

  list(
    ctx: TicketingContext,
    filters: { assigneeId?: number; status?: TicketStatus; dueBefore?: string; page?: number; pageSize?: number }
  ) {
    return listTickets(ctx, filters);
  }

  comment(ctx: TicketingContext, id: number, body: { comment: string }) {
    return addComment(ctx, id, body);
  }
}
