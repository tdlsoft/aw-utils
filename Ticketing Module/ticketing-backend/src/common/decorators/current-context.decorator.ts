import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { TicketingContext } from '@aw-utils/ticketing-engine';

export const CurrentContext = createParamDecorator(
  (_data: unknown, context: ExecutionContext): TicketingContext => {
    const req = context.switchToHttp().getRequest();
    return req.ticketingContext as TicketingContext;
  }
);
