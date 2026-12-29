import { env } from '../config/env';
import { DomainError } from '../common/errors/domainError';
import {
  AuditEventRepository,
  AuditTrailInsertRow,
  AuditTrailQueryCriteria,
} from '../repositories/auditEvent.repository';
import { AuditEventInput } from '../schemas/auditEvent';
import { redactSensitiveFields } from '../utils/sanitize';

export class AuditEventService {
  constructor(
    private readonly repo: AuditEventRepository = new AuditEventRepository(),
    private readonly maxBatchSize: number = env.maxBatchSize
  ) {}

  private toInsertRow(event: AuditEventInput): AuditTrailInsertRow {
    return {
      eventUuid: event.eventUuid,
      tenantId: event.tenantId,
      serviceName: event.serviceName,
      sourceType: event.sourceType,
      resourceType: event.resourceType,
      resourceId: event.resourceId,
      actorId: event.actorId ?? null,
      actorRole: event.actorRole ?? null,
      action: event.action,
      oldValue: redactSensitiveFields(event.oldValue),
      newValue: redactSensitiveFields(event.newValue),
      metadata: redactSensitiveFields(event.metadata) ?? {},
      correlationId: event.correlationId ?? null,
      occurredAt: event.occurredAt,
    };
  }

  async recordSingle(event: AuditEventInput) {
    const { duplicate } = await this.repo.insertSingle(this.toInsertRow(event));
    return {
      accepted: true as const,
      eventUuid: event.eventUuid,
      duplicate,
    };
  }

  async recordBatch(events: AuditEventInput[]) {
    if (events.length === 0) {
      throw new DomainError(400, 'VALIDATION_ERROR', 'events batch cannot be empty', [
        { field: 'events', issue: 'Array length must be at least 1' },
      ]);
    }

    if (events.length > this.maxBatchSize) {
      throw new DomainError(
        400,
        'VALIDATION_ERROR',
        `events batch cannot exceed ${this.maxBatchSize} items`,
        [
          {
            field: 'events',
            issue: `Array length ${events.length} exceeds max ${this.maxBatchSize}`,
          },
        ]
      );
    }

    const rows = events.map((e) => this.toInsertRow(e));
    return this.repo.insertBatch(rows);
  }

  async query(criteria: AuditTrailQueryCriteria) {
    const { events, totalCount } = await this.repo.query(criteria);
    return {
      events,
      totalCount,
      pageNumber: criteria.pageNumber,
      itemsPerPage: criteria.itemsPerPage,
    };
  }

  async checkHealth(): Promise<boolean> {
    try {
      await this.repo.ping();
      return true;
    } catch {
      return false;
    }
  }
}
