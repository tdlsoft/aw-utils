import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse();
    const correlationId = (req.headers['x-correlation-id'] as string) || randomUUID();
    req.headers['x-correlation-id'] = correlationId;
    res.setHeader('x-correlation-id', correlationId);

    return next.handle().pipe(
      map((payload) => {
        if (payload && typeof payload === 'object' && 'data' in payload && 'meta' in payload) {
          return {
            success: true,
            data: (payload as { data: unknown }).data,
            meta: {
              ...(payload as { meta: Record<string, unknown> }).meta,
              correlationId,
              timestamp: new Date().toISOString()
            }
          };
        }
        return {
          success: true,
          data: payload,
          meta: { correlationId, timestamp: new Date().toISOString() }
        };
      })
    );
  }
}
