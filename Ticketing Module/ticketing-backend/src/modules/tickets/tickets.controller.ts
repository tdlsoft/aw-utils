import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TicketingContext } from '@aw-utils/ticketing-engine';
import { CurrentContext } from '../../common/decorators/current-context.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard, RequirePermissions } from '../../common/guards/permissions.guard';
import {
  AddCommentDto,
  AddTicketDto,
  ListTicketsQueryDto,
  TransitionDto,
  UpdateTicketDto
} from './tickets.dto';
import { TicketsService } from './tickets.service';

@ApiTags('Tickets')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('api/v1')
export class TicketsController {
  constructor(private readonly ticketsService: TicketsService) {}

  @Post('tasks/:taskId/tickets')
  @RequirePermissions('ticket.add')
  add(
    @CurrentContext() ctx: TicketingContext,
    @Param('taskId', ParseIntPipe) taskId: number,
    @Body() body: AddTicketDto
  ) {
    return this.ticketsService.add(ctx, taskId, body);
  }

  @Patch('tickets/:id')
  @RequirePermissions('ticket.transition')
  update(
    @CurrentContext() ctx: TicketingContext,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateTicketDto
  ) {
    return this.ticketsService.update(ctx, id, body);
  }

  @Post('tickets/:id/transition')
  @RequirePermissions('ticket.transition')
  transition(
    @CurrentContext() ctx: TicketingContext,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: TransitionDto
  ) {
    return this.ticketsService.transition(ctx, id, body);
  }

  @Get('tickets')
  list(@CurrentContext() ctx: TicketingContext, @Query() query: ListTicketsQueryDto) {
    return this.ticketsService.list(ctx, query);
  }

  @Post('tickets/:id/comments')
  comment(
    @CurrentContext() ctx: TicketingContext,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: AddCommentDto
  ) {
    return this.ticketsService.comment(ctx, id, body);
  }
}
