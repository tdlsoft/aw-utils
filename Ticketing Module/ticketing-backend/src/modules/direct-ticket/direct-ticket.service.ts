import { Injectable } from '@nestjs/common';
import { createTask, TicketingContext } from '@aw-utils/ticketing-engine';
import { CreateDirectTicketDto } from './direct-ticket.dto';

@Injectable()
export class DirectTicketService {
  createDirectTicket(ctx: TicketingContext, body: CreateDirectTicketDto) {
    return createTask(ctx, {
      subjectType: 'individual',
      subjectId: body.requesterId,
      title: body.title,
      metadata: body.metadata
    });
  }
}
