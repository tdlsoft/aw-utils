import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';

interface JwtClaims {
  sub: number | string;
  tenantId: number;
  roles?: string[];
  permissions?: string[];
  accountType?: 'ORGANIZATION' | 'INDIVIDUAL';
}

function resolveApiKey(apiKey: string): { tenantId: number; tenantScope: 'ORGANIZATION' | 'INDIVIDUAL' } | null {
  const raw = process.env.SERVICE_API_KEYS ?? '';
  for (const entry of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    const [key, tenantIdStr, scope] = entry.split(':');
    if (key === apiKey && tenantIdStr && !Number.isNaN(Number(tenantIdStr))) {
      return {
        tenantId: Number(tenantIdStr),
        tenantScope: scope === 'INDIVIDUAL' ? 'INDIVIDUAL' : 'ORGANIZATION'
      };
    }
  }
  return null;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();

    // 1. Check x-api-key for server-to-server B2B / B2C integrations
    const apiKey = req.headers?.['x-api-key'] as string | undefined;
    if (apiKey) {
      const resolved = resolveApiKey(apiKey);
      if (!resolved) {
        throw new UnauthorizedException('Invalid x-api-key.');
      }
      req.user = {
        sub: 0,
        tenantId: resolved.tenantId,
        roles: ['TENANT_ADMIN'],
        tenantScope: resolved.tenantScope
      };
      req.ticketingContext = {
        tenantId: resolved.tenantId,
        actor: { id: 0, roles: ['TENANT_ADMIN'] }
      };
      return true;
    }

    // 2. Otherwise verify Bearer JWT for B2B / B2C portal users
    const authHeader = req.headers?.authorization as string | undefined;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing or invalid Authorization header.');
    }

    const token = authHeader.slice(7);
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new UnauthorizedException('Server JWT configuration missing.');
    }

    try {
      const decoded = jwt.verify(token, secret) as JwtClaims;
      req.user = decoded;
      req.ticketingContext = {
        tenantId: Number(decoded.tenantId),
        actor: {
          id: Number(decoded.sub),
          roles: Array.isArray(decoded.roles) ? decoded.roles : []
        }
      };
      return true;
    } catch {
      throw new UnauthorizedException('Invalid or expired token.');
    }
  }
}
