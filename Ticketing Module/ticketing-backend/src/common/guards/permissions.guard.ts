import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export const PERMISSIONS_KEY = 'required_permissions';
export const ROLES_KEY = 'required_roles';

/**
 * Attaches required permission keys to a controller or route handler.
 */
export const RequirePermissions = (...permissions: string[]) => SetMetadata(PERMISSIONS_KEY, permissions);

/**
 * Attaches required role codes to a controller or route handler.
 */
export const RequireRoles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass()
    ]);
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass()
    ]);

    if ((!requiredPermissions || requiredPermissions.length === 0) && (!requiredRoles || requiredRoles.length === 0)) {
      return true;
    }

    const req = context.switchToHttp().getRequest();
    const user = req.user as { roles?: string[]; permissions?: string[] } | undefined;
    if (!user) {
      throw new ForbiddenException('Missing authenticated user context.');
    }

    const userRoles = Array.isArray(user.roles) ? user.roles : [];
    const userPerms = Array.isArray(user.permissions) ? user.permissions : [];

    // TENANT_ADMIN / PLATFORM_ADMIN bypass granular permission checks only if no explicit role restriction fails
    if (requiredRoles && requiredRoles.length > 0) {
      const hasRole = requiredRoles.some((r) => userRoles.includes(r));
      if (!hasRole) {
        throw new ForbiddenException(`Requires one of roles: ${requiredRoles.join(', ')}`);
      }
    }

    if (requiredPermissions && requiredPermissions.length > 0) {
      if (userRoles.includes('PLATFORM_ADMIN') || userRoles.includes('TENANT_ADMIN')) {
        return true;
      }
      const hasPerm = requiredPermissions.some((p) => userPerms.includes(p));
      if (!hasPerm) {
        throw new ForbiddenException(`Requires permission: ${requiredPermissions.join(' or ')}`);
      }
    }

    return true;
  }
}
