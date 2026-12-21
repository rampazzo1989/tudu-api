import {
  ExecutionContext,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { createHash } from 'crypto';
import { PrismaService } from '../../../prisma/prisma.service';

export const API_TOKEN_PREFIX = 'tudu_pat_';

export function hashApiToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(@Optional() private readonly prisma?: PrismaService) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const rawApiToken = this.extractApiToken(request);

    if (rawApiToken) {
      return this.validateApiToken(request, rawApiToken);
    }

    const result = await super.canActivate(context);
    if (result && request.user) {
      request.user.authMethod = 'jwt';
    }
    return Boolean(result);
  }

  private extractApiToken(request: any): string | null {
    const headers = request?.headers || {};

    const apiKeyHeader = headers['x-api-key'];
    if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim().length > 0) {
      return apiKeyHeader.trim();
    }

    const authHeader = headers['authorization'];
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token.startsWith(API_TOKEN_PREFIX)) {
        return token;
      }
    }

    return null;
  }

  private async validateApiToken(request: any, rawToken: string): Promise<boolean> {
    if (!rawToken.startsWith(API_TOKEN_PREFIX) || rawToken.length < API_TOKEN_PREFIX.length + 16) {
      throw new UnauthorizedException('Invalid API token format');
    }

    if (!this.prisma) {
      throw new UnauthorizedException('API token authentication is unavailable');
    }

    const tokenHash = hashApiToken(rawToken);
    const apiToken = await this.prisma.apiToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: { subscription: true },
        },
      },
    });

    if (!apiToken || apiToken.revokedAt) {
      throw new UnauthorizedException('Invalid or revoked API token');
    }

    const now = new Date();
    if (apiToken.expiresAt && apiToken.expiresAt <= now) {
      throw new UnauthorizedException('API token has expired');
    }

    const user = apiToken.user;
    if (!user) {
      throw new UnauthorizedException('User no longer exists');
    }

    const isPro =
      user.subscription &&
      ((user.subscription.status === 'TRIALING' &&
        (!user.subscription.trialEndsAt || user.subscription.trialEndsAt > now)) ||
        (user.subscription.status === 'ACTIVE' &&
          (!user.subscription.currentPeriodEndsAt || user.subscription.currentPeriodEndsAt > now)));

    request.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      isPro: !!isPro,
      subscription: user.subscription,
      authMethod: 'api_token',
      apiTokenId: apiToken.id,
    };

    // Update lastUsedAt asynchronously without adding latency to the request
    this.prisma.apiToken
      .update({
        where: { id: apiToken.id },
        data: { lastUsedAt: now },
      })
      .catch(() => {});

    return true;
  }
}
