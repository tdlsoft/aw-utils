import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ActivityType, TicketingContext } from '@aw-utils/ticketing-engine';
import { CurrentContext } from '../../common/decorators/current-context.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard, RequirePermissions } from '../../common/guards/permissions.guard';
import { CreateTaskDto, ListTasksQueryDto } from './tasks.dto';
import { TasksService } from './tasks.service';

@ApiTags('Tasks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('api/v1/tasks')
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Post()
  @RequirePermissions('task.create.template', 'task.create.adhoc')
  create(@CurrentContext() ctx: TicketingContext, @Body() body: CreateTaskDto) {
    return this.tasksService.create(ctx, body);
  }

  @Get()
  list(@CurrentContext() ctx: TicketingContext, @Query() query: ListTasksQueryDto) {
    return this.tasksService.list(ctx, query);
  }

  @Get(':id')
  get(@CurrentContext() ctx: TicketingContext, @Param('id', ParseIntPipe) id: number) {
    return this.tasksService.get(ctx, id);
  }

  @Get(':taskId/history')
  history(
    @CurrentContext() ctx: TicketingContext,
    @Param('taskId', ParseIntPipe) taskId: number,
    @Query('type') type?: ActivityType
  ) {
    return this.tasksService.history(ctx, taskId, type);
  }
}
