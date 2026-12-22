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
export const OAUTH_ACCESS_TOKEN_PREFIX = 'tudu_oat_';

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
    const extracted = this.extractCustomToken(request);

    if (extracted?.type === 'api_token') {
      return this.validateApiToken(request, extracted.token);
    }

    if (extracted?.type === 'oauth') {
      return this.validateOAuthToken(request, extracted.token);
    }

    const result = await super.canActivate(context);
    if (result && request.user) {
      request.user.authMethod = 'jwt';
      request.user.scopes = ['*'];
    }
    return Boolean(result);
  }

  private extractCustomToken(
    request: any,
  ): { type: 'api_token' | 'oauth'; token: string } | null {
    const headers = request?.headers || {};

    const apiKeyHeader = headers['x-api-key'];
    if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim().length > 0) {
      const trimmed = apiKeyHeader.trim();
      if (trimmed.startsWith(OAUTH_ACCESS_TOKEN_PREFIX)) {
        return { type: 'oauth', token: trimmed };
      }
      return { type: 'api_token', token: trimmed };
    }

    const authHeader = headers['authorization'];
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token.startsWith(API_TOKEN_PREFIX)) {
        return { type: 'api_token', token };
      }
      if (token.startsWith(OAUTH_ACCESS_TOKEN_PREFIX)) {
        return { type: 'oauth', token };
      }
    }

    return null;
  }

  private isSubscriptionActive(subscription: any, now: Date): boolean {
    if (!subscription) return false;
    return (
      (subscription.status === 'TRIALING' &&
        (!subscription.trialEndsAt || subscription.trialEndsAt > now)) ||
      (subscription.status === 'ACTIVE' &&
        (!subscription.currentPeriodEndsAt || subscription.currentPeriodEndsAt > now))
    );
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

    request.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      isPro: this.isSubscriptionActive(user.subscription, now),
      subscription: user.subscription,
      authMethod: 'api_token',
      apiTokenId: apiToken.id,
      scopes: apiToken.scopes && apiToken.scopes.length > 0 ? apiToken.scopes : ['*'],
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

  private async validateOAuthToken(request: any, rawToken: string): Promise<boolean> {
    if (
      !rawToken.startsWith(OAUTH_ACCESS_TOKEN_PREFIX) ||
      rawToken.length < OAUTH_ACCESS_TOKEN_PREFIX.length + 16
    ) {
      throw new UnauthorizedException('Invalid OAuth access token format');
    }

    const oauthTokenModel = (this.prisma as any)?.oAuthToken;
    if (!oauthTokenModel) {
      throw new UnauthorizedException('OAuth authentication is unavailable');
    }

    const accessTokenHash = hashApiToken(rawToken);
    const record = await oauthTokenModel.findUnique({
      where: { accessTokenHash },
      include: {
        user: {
          include: { subscription: true },
        },
      },
    });

    if (!record || record.revokedAt) {
      throw new UnauthorizedException('Invalid or revoked OAuth access token');
    }

    const now = new Date();
    if (record.expiresAt && new Date(record.expiresAt) <= now) {
      throw new UnauthorizedException('OAuth access token has expired');
    }

    const user = record.user;
    if (!user) {
      throw new UnauthorizedException('User no longer exists');
    }

    request.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      isPro: this.isSubscriptionActive(user.subscription, now),
      subscription: user.subscription,
      authMethod: 'oauth',
      oauthTokenId: record.id,
      oauthClientId: record.clientId,
      scopes:
        record.scopes && record.scopes.length > 0
          ? record.scopes
          : ['tasks:read', 'tasks:write'],
    };

    oauthTokenModel
      .update({
        where: { id: record.id },
        data: { lastUsedAt: now },
      })
      .catch(() => {});

    return true;
  }
}
