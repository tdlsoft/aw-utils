import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TicketingContext } from '@aw-utils/ticketing-engine';
import { CurrentContext } from '../../common/decorators/current-context.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard, RequirePermissions } from '../../common/guards/permissions.guard';
import { AdoptTemplateDto, CreateTemplateDto } from './templates.dto';
import { TemplatesService } from './templates.service';

@ApiTags('Templates')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('api/v1')
export class TemplatesController {
  constructor(private readonly templatesService: TemplatesService) {}

  @Get('template-library')
  listLibrary(@CurrentContext() ctx: TicketingContext) {
    return this.templatesService.listLibrary(ctx);
  }

  @Get('template-library/:code')
  getLibrary(@CurrentContext() ctx: TicketingContext, @Param('code') code: string) {
    return this.templatesService.getLibrary(ctx, code);
  }

  @Post('templates/adopt')
  @RequirePermissions('template.tenant.manage')
  adopt(@CurrentContext() ctx: TicketingContext, @Body() body: AdoptTemplateDto) {
    return this.templatesService.adopt(ctx, body);
  }

  @Post('templates')
  @RequirePermissions('template.tenant.manage')
  create(@CurrentContext() ctx: TicketingContext, @Body() body: CreateTemplateDto) {
    return this.templatesService.create(ctx, body);
  }

  @Get('templates')
  list(@CurrentContext() ctx: TicketingContext) {
    return this.templatesService.list(ctx);
  }

  @Get('templates/:idOrCode')
  get(@CurrentContext() ctx: TicketingContext, @Param('idOrCode') idOrCode: string) {
    const parsed = /^\d+$/.test(idOrCode) ? Number(idOrCode) : idOrCode;
    return this.templatesService.get(ctx, parsed);
  }
}
