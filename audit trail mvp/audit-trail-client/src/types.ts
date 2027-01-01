export type SourceType = 'UI' | 'API' | 'CONNECTOR' | 'SYSTEM';

export interface AuditLogger {
  error: (message: string, meta?: unknown) => void;
  debug?: (message: string, meta?: unknown) => void;
}

export interface AuditTrailClientConfig {
  baseUrl: string;
  apiKey: string;
  serviceName: string;
  timeoutMs?: number;
  getCorrelationId?: () => string | undefined;
  /** Logger context of the current request, sent to the service as `context` */
  getLogContext?: () => Record<string, unknown> | undefined;
}

export interface AuditTrailEventInput {
  tenantId: number;
  sourceType: SourceType;
  resourceType: string;
  resourceId: string;
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  oldValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
  correlationId?: string | null;
  eventUuid?: string;
  occurredAt?: string;
}

export interface SaveAuditTrailSuccess {
  accepted: true;
  eventUuid: string;
  duplicate: boolean;
}

export interface SaveAuditTrailFailure {
  accepted: false;
  eventUuid: string;
  errorCode: 'AUDIT_SERVICE_UNREACHABLE' | string;
}

export type SaveAuditTrailResult = SaveAuditTrailSuccess | SaveAuditTrailFailure;

export interface SaveAuditTrailBatchResult {
  acceptedCount: number;
  duplicateCount: number;
  accepted?: boolean;
  errorCode?: string;
}

export interface QueryAuditTrailFilters {
  tenantId: number;
  resourceType?: string;
  resourceId?: string;
  actorId?: string;
  action?: string;
  serviceName?: string;
  correlationId?: string;
  fromDate?: string;
  toDate?: string;
  pageNumber?: number;
  itemsPerPage?: number;
}

export interface AuditTrailRecord {
  eventUuid: string;
  tenantId: number;
  serviceName: string;
  sourceType: SourceType;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  correlationId: string | null;
  occurredAt: string;
  createdAt: string;
}

export interface QueryAuditTrailResult {
  events: AuditTrailRecord[];
  totalCount: number;
  pageNumber: number;
  itemsPerPage: number;
}

export interface AuditTrailClient {
  saveAuditTrail(event: AuditTrailEventInput): Promise<SaveAuditTrailResult>;
  saveAuditTrailBatch(
    events: AuditTrailEventInput[]
  ): Promise<SaveAuditTrailBatchResult>;
  queryAuditTrail(
    filters: QueryAuditTrailFilters
  ): Promise<QueryAuditTrailResult>;
}
