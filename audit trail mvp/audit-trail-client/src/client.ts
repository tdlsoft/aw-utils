import crypto from 'crypto';
import { logger } from './loggerUtil';
import {
  AuditTrailClient,
  AuditTrailClientConfig,
  AuditTrailEventInput,
  QueryAuditTrailFilters,
  QueryAuditTrailResult,
  SaveAuditTrailBatchResult,
  SaveAuditTrailResult,
} from './types';

const DEFAULT_TIMEOUT_MS = 3000;

export function createAuditTrailClient(
  config: AuditTrailClientConfig
): AuditTrailClient {
  const baseUrl = config.baseUrl.replace(/\/+$/, '');
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  
  function enrichEvent(event: AuditTrailEventInput) {
    return {
      ...event,
      eventUuid: event.eventUuid ?? crypto.randomUUID(),
      serviceName: config.serviceName,
      correlationId: event.correlationId ?? config.getCorrelationId?.(),
      occurredAt: event.occurredAt ?? new Date().toISOString(),
    };
  }

  async function requestWithTimeout(
    path: string,
    init: RequestInit,
    details: Record<string, unknown>
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(`${baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': config.apiKey,
          ...(init.headers ?? {}),
        },
      });
    } catch (err) {
      // Only our timer aborts the request, so an aborted signal means a timeout
      if (controller.signal.aborted) {
        logger.error(
          'Audit trail service request timed out',
          { timeoutMs, ...details },
          err
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async saveAuditTrail(
      event: AuditTrailEventInput
    ): Promise<SaveAuditTrailResult> {
      const payload = enrichEvent(event);

      try {
        const res = await requestWithTimeout('/api/v1/audit-trail-events', {
          method: 'POST',
          body: JSON.stringify({ ...payload, context: config.getLogContext?.() }),
        }, {
          tenantId: payload.tenantId,
          eventUuid: payload.eventUuid,
          action: payload.action,
          resourceType: payload.resourceType,
          resourceId: payload.resourceId,
          correlationId: payload.correlationId,
        });

        const data = (await res.json()) as Record<string, unknown>;
        if (!res.ok) {
          logger.error('Audit trail service rejected event', {
            status: res.status,
            error: data,
            eventUuid: payload.eventUuid,
            action: payload.action,
            resourceType: payload.resourceType,
            resourceId: payload.resourceId,
            correlationId: payload.correlationId,
          });
          return {
            accepted: false,
            eventUuid: payload.eventUuid,
            errorCode: String(data.errorCode ?? 'AUDIT_SERVICE_ERROR'),
          };
        }

        return {
          accepted: true,
          eventUuid: String(data.eventUuid ?? payload.eventUuid),
          duplicate: Boolean(data.duplicate),
        };
      } catch (err) {
        logger.error('Audit trail service unreachable during saveAuditTrail', {
          err,
          correlationId: payload.correlationId,
          eventUuid: payload.eventUuid,
          action: payload.action,
          resourceType: payload.resourceType,
          resourceId: payload.resourceId,
        });
        return {
          accepted: false,
          eventUuid: payload.eventUuid,
          errorCode: 'AUDIT_SERVICE_UNREACHABLE',
        };
      }
    },

    async saveAuditTrailBatch(
      events: AuditTrailEventInput[]
    ): Promise<SaveAuditTrailBatchResult> {
      const enriched = events.map(enrichEvent);

      try {
        const res = await requestWithTimeout(
          '/api/v1/audit-trail-events/batch',
          {
            method: 'POST',
            body: JSON.stringify({
              events: enriched,
              context: config.getLogContext?.(),
            }),
          },
          {
            batchSize: enriched.length,
            eventUuids: enriched.map((event) => event.eventUuid),
          }
        );

        const data = (await res.json()) as Record<string, unknown>;
        if (!res.ok) {
          logger.error('Audit trail service rejected batch', {
            status: res.status,
            error: data,
            batchSize: enriched.length,
          });
          return {
            acceptedCount: 0,
            duplicateCount: 0,
            accepted: false,
            errorCode: String(data.errorCode ?? 'AUDIT_SERVICE_ERROR'),
          };
        }

        return {
          acceptedCount: Number(data.acceptedCount ?? 0),
          duplicateCount: Number(data.duplicateCount ?? 0),
        };
      } catch (err) {
        logger.error(
          'Audit trail service unreachable during saveAuditTrailBatch',
          { err, batchSize: enriched.length }
        );
        return {
          acceptedCount: 0,
          duplicateCount: 0,
          accepted: false,
          errorCode: 'AUDIT_SERVICE_UNREACHABLE',
        };
      }
    },

    async queryAuditTrail(
      filters: QueryAuditTrailFilters
    ): Promise<QueryAuditTrailResult> {
      const params = new URLSearchParams();
      for (const [key, val] of Object.entries(filters)) {
        if (val !== undefined && val !== null) {
          params.set(key, String(val));
        }
      }

      const res = await requestWithTimeout(
        `/api/v1/audit-trail-events?${params.toString()}`,
        { method: 'GET' },
        { filters }
      );

      const data = (await res.json()) as QueryAuditTrailResult & {
        errorCode?: string;
        message?: string;
      };

      if (!res.ok) {
        throw new Error(
          `queryAuditTrail failed (${res.status}): ${data.errorCode ?? 'ERROR'} - ${data.message ?? 'Unknown error'}`
        );
      }

      return data;
    },
  };
}
