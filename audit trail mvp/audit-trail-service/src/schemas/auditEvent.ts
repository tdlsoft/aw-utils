import { z } from 'zod';

const upperSnakeCaseRegex = /^[A-Z][A-Z0-9_]*$/;

// Caller's logger context: used for logging only, never stored
const logContextSchema = z.record(z.unknown()).optional();

export const auditEventSchema = z.object({
  eventUuid: z.string().uuid('eventUuid must be a valid UUID'),
  tenantId: z.coerce.number().int().positive('tenantId must be a positive integer'),
  serviceName: z.string().trim().min(1, 'serviceName is required'),
  sourceType: z.enum(['UI', 'API', 'CONNECTOR', 'SYSTEM']),
  actorId: z.string().trim().min(1).nullable().optional(),
  actorRole: z.string().trim().min(1).nullable().optional(),
  action: z
    .string()
    .trim()
    .min(1, 'action is required')
    .regex(upperSnakeCaseRegex, 'action must be UPPER_SNAKE_CASE (e.g. TICKET_STATUS_CHANGED)'),
  resourceType: z
    .string()
    .trim()
    .min(1, 'resourceType is required')
    .regex(upperSnakeCaseRegex, 'resourceType must be UPPER_SNAKE_CASE (e.g. TICKET, DOCUMENT)'),
  resourceId: z.string().trim().min(1, 'resourceId is required'),
  oldValue: z.record(z.unknown()).nullable().optional(),
  newValue: z.record(z.unknown()).nullable().optional(),
  metadata: z.record(z.unknown()).optional().default({}),
  correlationId: z.string().trim().min(1).nullable().optional(),
  occurredAt: z
    .string()
    .datetime({ offset: true, message: 'occurredAt must be an ISO-8601 UTC timestamp' }),
  context: logContextSchema,
});

export type AuditEventInput = z.infer<typeof auditEventSchema>;

export const batchAuditEventsSchema = z.object({
  events: z.array(auditEventSchema),
  context: logContextSchema,
});

export const queryAuditTrailSchema = z.object({
  tenantId: z.coerce.number().int().positive(),
  resourceType: z.string().trim().min(1).optional(),
  resourceId: z.string().trim().min(1).optional(),
  actorId: z.string().trim().min(1).optional(),
  action: z.string().trim().min(1).optional(),
  serviceName: z.string().trim().min(1).optional(),
  correlationId: z.string().trim().min(1).optional(),
  fromDate: z.string().datetime({ offset: true }).optional(),
  toDate: z.string().datetime({ offset: true }).optional(),
  pageNumber: z.coerce.number().int().min(1).default(1),
  itemsPerPage: z.coerce.number().int().min(1).max(100).default(20),
});

export type QueryAuditTrailInput = z.infer<typeof queryAuditTrailSchema>;
