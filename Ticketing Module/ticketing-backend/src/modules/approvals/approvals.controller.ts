import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TicketingContext } from '@aw-utils/ticketing-engine';
import { CurrentContext } from '../../common/decorators/current-context.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard, RequirePermissions } from '../../common/guards/permissions.guard';
import { DecideApprovalDto } from './approvals.dto';
import { ApprovalsService } from './approvals.service';

@ApiTags('Approvals')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('api/v1/approvals')
export class ApprovalsController {
  constructor(private readonly approvalsService: ApprovalsService) {}

  @Get('pending')
  @RequirePermissions('approval.decide')
  pending(@CurrentContext() ctx: TicketingContext, @Query() query: PaginationQueryDto) {
    return this.approvalsService.pending(ctx, query);
  }

  @Post(':id/decide')
  @RequirePermissions('approval.decide')
  decide(
    @CurrentContext() ctx: TicketingContext,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: DecideApprovalDto
  ) {
    return this.approvalsService.decide(ctx, id, body);
  }
}
