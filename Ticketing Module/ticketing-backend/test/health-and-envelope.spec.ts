import { ForbiddenException, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppError } from '@aw-utils/ticketing-engine';
import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';
import { PaginationQueryDto } from '../src/common/dto/pagination.dto';

describe('ticketing-backend GlobalExceptionFilter, PermissionsGuard & DTOs', () => {
  it('maps AppError into the uniform error envelope', () => {
    const filter = new GlobalExceptionFilter();
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });

    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ headers: { 'x-correlation-id': 'req-123' } })
      })
    } as never;

    filter.catch(new AppError('BLOCKED', 'Blocked by PAN verification', { blockedBy: [101] }), host);

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: {
          code: 'BLOCKED',
          message: 'Blocked by PAN verification',
          details: { blockedBy: [101] }
        },
        meta: expect.objectContaining({ correlationId: 'req-123' })
      })
    );
  });

  it('rejects requests missing required permissions with ForbiddenException', () => {
    const reflector = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(['reports.view'])
        .mockReturnValueOnce(undefined)
    } as unknown as Reflector;

    const guard = new PermissionsGuard(reflector);
    const context = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ user: { roles: ['STAFF'], permissions: ['ticket.transition'] } })
      })
    } as never;

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('rejects pageSize > 100 in PaginationQueryDto via ValidationPipe', async () => {
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
    await expect(
      pipe.transform({ page: '1', pageSize: '150' }, { type: 'query', metatype: PaginationQueryDto })
    ).rejects.toThrow();
  });
});
