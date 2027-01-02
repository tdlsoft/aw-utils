import { Injectable } from '@nestjs/common';
import {
  ActivityType,
  createTask,
  CreateTaskInput,
  getHistory,
  getTask,
  listTasks,
  TicketingContext
} from '@aw-utils/ticketing-engine';

@Injectable()
export class TasksService {
  create(ctx: TicketingContext, body: CreateTaskInput) {
    return createTask(ctx, body);
  }

  list(
    ctx: TicketingContext,
    filters: { subjectType?: string; subjectId?: string; page?: number; pageSize?: number }
  ) {
    return listTasks(ctx, filters);
  }

  get(ctx: TicketingContext, id: number) {
    return getTask(ctx, id);
  }

  history(ctx: TicketingContext, taskId: number, type?: ActivityType) {
    return getHistory(ctx, { taskId, type });
  }
}
