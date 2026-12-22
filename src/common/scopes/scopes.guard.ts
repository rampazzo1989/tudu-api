import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { REQUIRED_SCOPES_KEY } from './require-scopes.decorator';
import { hasRequiredScopes } from './scopes.constants';

@Injectable()
export class ScopesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredScopes = this.reflector.getAllAndOverride<string[]>(
      REQUIRED_SCOPES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredScopes || requiredScopes.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request?.user;
    if (!user) {
      return false;
    }

    // Standard user JWT sessions always have full access
    if (user.authMethod === 'jwt') {
      return true;
    }

    if (!hasRequiredScopes(user.scopes, requiredScopes)) {
      throw new ForbiddenException({
        error: 'insufficient_scope',
        requiredScopes,
        grantedScopes: user.scopes || [],
        message: `Insufficient scope. Required: ${requiredScopes.join(', ')}`,
      });
    }

    return true;
  }
}
