import { Injectable } from '@nestjs/common';
import {
  adoptTemplate,
  AdoptTemplateInput,
  createTemplate,
  CreateTemplateInput,
  getLibraryTemplate,
  getTemplate,
  listLibraryTemplates,
  listTemplates,
  TicketingContext
} from '@aw-utils/ticketing-engine';

@Injectable()
export class TemplatesService {
  listLibrary(ctx: TicketingContext) {
    return listLibraryTemplates(ctx);
  }

  getLibrary(ctx: TicketingContext, code: string) {
    return getLibraryTemplate(ctx, code);
  }

  adopt(ctx: TicketingContext, body: AdoptTemplateInput) {
    return adoptTemplate(ctx, body);
  }

  create(ctx: TicketingContext, body: CreateTemplateInput) {
    return createTemplate(ctx, body);
  }

  list(ctx: TicketingContext) {
    return listTemplates(ctx);
  }

  get(ctx: TicketingContext, idOrCode: number | string) {
    return getTemplate(ctx, idOrCode);
  }
}
