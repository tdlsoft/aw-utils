import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TicketingContext } from '@aw-utils/ticketing-engine';
import { CurrentContext } from '../../common/decorators/current-context.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard, RequirePermissions } from '../../common/guards/permissions.guard';
import { ReportsService } from './reports.service';

@ApiTags('Reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions('reports.view')
@Controller('api/v1/reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('task-summary')
  getTaskSummary(@CurrentContext() ctx: TicketingContext) {
    return this.reportsService.taskSummary(ctx);
  }

  @Get('bottlenecks')
  getBottlenecks(@CurrentContext() ctx: TicketingContext) {
    return this.reportsService.bottlenecks(ctx);
  }

  @Get('approvals')
  getApprovals(@CurrentContext() ctx: TicketingContext) {
    return this.reportsService.approvals(ctx);
  }

  @Get('overdue')
  getOverdue(@CurrentContext() ctx: TicketingContext, @Query() query: PaginationQueryDto) {
    return this.reportsService.overdue(ctx, query);
  }
}
