import { Module } from '@nestjs/common';
import { DirectTicketController } from './direct-ticket.controller';
import { DirectTicketService } from './direct-ticket.service';

@Module({
  controllers: [DirectTicketController],
  providers: [DirectTicketService]
})
export class DirectTicketModule {}
