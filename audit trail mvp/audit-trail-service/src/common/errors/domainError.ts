export interface ErrorDetail {
  field: string;
  issue: string;
}

export type AuditErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'VALIDATION_ERROR'
  | 'INVALID_QUERY'
  | 'RATE_LIMIT_EXCEEDED'
  | 'PAYLOAD_TOO_LARGE'
  | 'INTERNAL_ERROR';

export class DomainError extends Error {
  public readonly statusCode: number;
  public readonly errorCode: AuditErrorCode;
  public readonly details?: ErrorDetail[];

  constructor(
    statusCode: number,
    errorCode: AuditErrorCode,
    message: string,
    details?: ErrorDetail[]
  ) {
    super(message);
    this.name = 'DomainError';
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.details = details;
  }
}
