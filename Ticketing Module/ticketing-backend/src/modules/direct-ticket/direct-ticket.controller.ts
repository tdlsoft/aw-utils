import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { CurrentContext } from '../../common/decorators/current-context.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { TicketingContext } from '@aw-utils/ticketing-engine';
import { CreateDirectTicketDto } from './direct-ticket.dto';
import { DirectTicketService } from './direct-ticket.service';

@ApiTags('Direct Tickets')
@ApiBearerAuth()
@ApiHeader({ name: 'x-api-key', required: false, description: 'Service API key for external integrations' })
@UseGuards(JwtAuthGuard)
@Controller('api/v1/direct-tickets')
export class DirectTicketController {
  constructor(private readonly directTicketService: DirectTicketService) {}

  @Post()
  create(@CurrentContext() ctx: TicketingContext, @Body() body: CreateDirectTicketDto) {
    return this.directTicketService.createDirectTicket(ctx, body);
  }
}
