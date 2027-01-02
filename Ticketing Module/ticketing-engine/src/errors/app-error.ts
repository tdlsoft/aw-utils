import { AppErrorCode } from '../types';

const STATUS_BY_CODE: Record<AppErrorCode, number> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  INVALID_INPUT: 400,
  INVALID_TEMPLATE: 400,
  INVALID_TRANSITION: 409,
  BLOCKED: 409,
  HELD_BY_PARENT: 409,
  APPROVAL_REQUIRED: 409,
  TICKET_COMPLETED: 409,
  TEMPLATE_ITEMS_ONLY: 409,
  DEPENDENCY_CYCLE: 409
};

/**
 * Typed application exception thrown by @aw-utils/ticketing-engine and mapped by host controllers.
 */
export class AppError extends Error {
  public readonly code: AppErrorCode;
  public readonly httpStatus: number;
  public readonly details?: Record<string, unknown>;

  constructor(code: AppErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.httpStatus = STATUS_BY_CODE[code];
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}
