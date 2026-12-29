import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { ApiContext, env } from '../../config/env';
import { DomainError } from '../errors/domainError';
import { ApiKeyRepository, ApiKeyScope } from '../../repositories/apiKey.repository';

export interface AuthenticatedRequest extends Request {
  apiContext?: ApiContext;
}

const KEY_CACHE_TTL_MS = 60_000;
const keyCache = new Map<string, { context: ApiContext; expiresAt: number }>();
const defaultApiKeyRepo = new ApiKeyRepository();

export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function clearApiKeyCache(): void {
  keyCache.clear();
}

export function createRequireApiKey(
  apiKeyRepo: ApiKeyRepository = defaultApiKeyRepo
) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const rawKey = req.header('x-api-key');
    if (!rawKey) {
      res.status(401).json({
        errorCode: 'UNAUTHORIZED',
        message: 'Missing x-api-key header',
      });
      return;
    }

    const hash = sha256(rawKey);
    const now = Date.now();
    const cached = keyCache.get(hash);

    if (cached && now < cached.expiresAt) {
      req.apiContext = cached.context;
      next();
      return;
    }

    try {
      const dbKey = await apiKeyRepo.findActiveByHash(hash);
      if (dbKey) {
        const context: ApiContext = {
          name: dbKey.name,
          keyHash: dbKey.keyHash,
          scopes: dbKey.scopes,
          ...(dbKey.rateLimitPerMin ? { rateLimitPerMin: dbKey.rateLimitPerMin } : {}),
          ...(dbKey.allowedServiceNames ? { allowedServiceNames: dbKey.allowedServiceNames } : {}),
          ...(dbKey.allowedTenantIds ? { allowedTenantIds: dbKey.allowedTenantIds } : {}),
        };
        keyCache.set(hash, { context, expiresAt: now + KEY_CACHE_TTL_MS });
        req.apiContext = context;
        next();
        return;
      }
    } catch {
      // Fall through to env fallback if DB lookup fails
    }

    const envKey = env.apiKeys.find((k) => k.keyHash === hash);
    if (!envKey) {
      res.status(401).json({
        errorCode: 'UNAUTHORIZED',
        message: 'Invalid API key',
      });
      return;
    }

    keyCache.set(hash, { context: envKey, expiresAt: now + KEY_CACHE_TTL_MS });
    req.apiContext = envKey;
    next();
  };
}

export function requireScope(scope: ApiKeyScope) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const scopes = req.apiContext?.scopes ?? [];
    if (!scopes.includes(scope)) {
      res.status(403).json({
        errorCode: 'FORBIDDEN',
        message: `API key is missing required '${scope}' scope`,
      });
      return;
    }
    next();
  };
}

/**
 * Enforces tenantId and serviceName allow-lists on the authenticated API key.
 */
export function assertKeyCanAccess(
  apiContext: ApiContext | undefined,
  target: { tenantId: number; serviceName?: string }
): void {
  if (!apiContext) {
    throw new DomainError(401, 'UNAUTHORIZED', 'Missing authenticated API key context');
  }

  if (
    Array.isArray(apiContext.allowedTenantIds) &&
    apiContext.allowedTenantIds.length > 0 &&
    !apiContext.allowedTenantIds.includes(Number(target.tenantId))
  ) {
    throw new DomainError(
      403,
      'FORBIDDEN',
      `API key is not authorized for tenantId ${target.tenantId}`
    );
  }

  if (
    target.serviceName &&
    Array.isArray(apiContext.allowedServiceNames) &&
    apiContext.allowedServiceNames.length > 0 &&
    !apiContext.allowedServiceNames.includes(target.serviceName)
  ) {
    throw new DomainError(
      403,
      'FORBIDDEN',
      `API key is not authorized for serviceName '${target.serviceName}'`
    );
  }
}

export const requireApiKey = createRequireApiKey();
