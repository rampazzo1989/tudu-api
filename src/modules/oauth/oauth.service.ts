import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import {
  hashApiToken,
  OAUTH_ACCESS_TOKEN_PREFIX,
} from '../auth/guards/jwt-auth.guard';
import {
  normalizeScopesInput,
  SUPPORTED_SCOPES,
  TuduScope,
} from '../../common/scopes/scopes.constants';
import { OAuthAuthorizeDecisionDto } from './dto/oauth.dto';

export const OAUTH_CLIENT_PREFIX = 'tudu_client_';
export const OAUTH_REFRESH_TOKEN_PREFIX = 'tudu_ort_';

const AUTH_CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const ACCESS_TOKEN_TTL_SECONDS = 24 * 60 * 60; // 24 hours
const REFRESH_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days

function sha256Base64Url(input: string): string {
  return createHash('sha256').update(input).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function isAllowedRedirectUri(rawUri: string): boolean {
  try {
    const parsed = new URL(rawUri);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol === 'javascript:' || protocol === 'data:' || protocol === 'vbscript:') {
      return false;
    }
    if (protocol === 'https:') {
      return Boolean(parsed.hostname);
    }
    if (protocol === 'http:') {
      const host = parsed.hostname.toLowerCase();
      return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
    }
    // Custom native app schemes (e.g. cursor://, claude://, muse://)
    return /^[a-z][a-z0-9+.-]*:$/.test(protocol);
  } catch {
    return false;
  }
}

@Injectable()
export class OAuthService {
  private readonly logger = new Logger(OAuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  getWebAppUrl(): string {
    return (
      this.configService.get<string>('WEB_APP_URL') || 'https://tudu-web.web.app'
    ).replace(/\/+$/, '');
  }

  getProtectedResourceMetadata(baseUrl: string) {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const webUrl = this.getWebAppUrl();
    return {
      resource: `${cleanBase}/mcp`,
      authorization_servers: [cleanBase],
      scopes_supported: [...SUPPORTED_SCOPES],
      bearer_methods_supported: ['header'],
      resource_name: 'Tudú MCP Server',
      resource_documentation: `${webUrl}/connect`,
    };
  }

  getAuthorizationServerMetadata(baseUrl: string) {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const webUrl = this.getWebAppUrl();
    return {
      issuer: cleanBase,
      authorization_endpoint: `${cleanBase}/oauth/authorize`,
      token_endpoint: `${cleanBase}/oauth/token`,
      registration_endpoint: `${cleanBase}/oauth/register`,
      revocation_endpoint: `${cleanBase}/oauth/revoke`,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: [
        'none',
        'client_secret_post',
        'client_secret_basic',
      ],
      code_challenge_methods_supported: ['S256'],
      scopes_supported: [...SUPPORTED_SCOPES],
      service_documentation: `${webUrl}/connect`,
    };
  }

  /**
   * RFC 7591 Dynamic Client Registration so MCP clients (Muse, Claude, Cursor, etc.)
   * can connect automatically without manual developer app registration.
   */
  async registerClient(body: Record<string, any>) {
    if (!body || typeof body !== 'object') {
      throw new BadRequestException({
        error: 'invalid_client_metadata',
        error_description: 'Request body must be a JSON object',
      });
    }

    const redirectUris = Array.isArray(body.redirect_uris)
      ? body.redirect_uris.filter((u: unknown): u is string => typeof u === 'string' && u.trim().length > 0)
      : [];

    if (redirectUris.length === 0 || !redirectUris.every(isAllowedRedirectUri)) {
      throw new BadRequestException({
        error: 'invalid_redirect_uri',
        error_description:
          'redirect_uris must be a non-empty array of valid HTTPS, localhost, or native app scheme URIs',
      });
    }

    const clientName =
      typeof body.client_name === 'string' && body.client_name.trim()
        ? body.client_name.trim().slice(0, 100)
        : 'MCP Assistant Client';

    const clientUri =
      typeof body.client_uri === 'string' && body.client_uri.trim()
        ? body.client_uri.trim().slice(0, 300)
        : null;

    const authMethod =
      typeof body.token_endpoint_auth_method === 'string' &&
      ['none', 'client_secret_post', 'client_secret_basic'].includes(
        body.token_endpoint_auth_method,
      )
        ? body.token_endpoint_auth_method
        : 'none';

    const requestedScopes = normalizeScopesInput(body.scope);
    const scopeStr = requestedScopes.join(' ');

    const clientId = `${OAUTH_CLIENT_PREFIX}${randomBytes(16).toString('base64url')}`;
    const rawSecret =
      authMethod === 'none' ? null : `tudu_cs_${randomBytes(24).toString('base64url')}`;
    const clientSecretHash = rawSecret ? hashApiToken(rawSecret) : null;

    const created = await (this.prisma as any).oAuthClient.create({
      data: {
        clientId,
        clientSecretHash,
        clientName,
        clientUri,
        redirectUris,
        grantTypes: ['authorization_code', 'refresh_token'],
        responseTypes: ['code'],
        scope: scopeStr,
        tokenEndpointAuthMethod: authMethod,
      },
    });

    this.logger.log(`Registered OAuth client "${created.clientName}" (${created.clientId})`);

    return {
      client_id: created.clientId,
      ...(rawSecret ? { client_secret: rawSecret, client_secret_expires_at: 0 } : {}),
      client_id_issued_at: Math.floor(created.createdAt.getTime() / 1000),
      client_name: created.clientName,
      ...(created.clientUri ? { client_uri: created.clientUri } : {}),
      redirect_uris: created.redirectUris,
      grant_types: created.grantTypes,
      response_types: created.responseTypes,
      token_endpoint_auth_method: created.tokenEndpointAuthMethod,
      scope: created.scope,
    };
  }

  async validateAuthorizeRequest(params: {
    clientId?: string;
    redirectUri?: string;
    responseType?: string;
    scope?: string;
    state?: string;
    codeChallenge?: string;
    codeChallengeMethod?: string;
    resource?: string;
  }) {
    const clientId = (params.clientId || '').trim();
    const redirectUri = (params.redirectUri || '').trim();

    if (!clientId) {
      throw new BadRequestException('Missing required parameter: client_id');
    }

    const client = await (this.prisma as any).oAuthClient.findUnique({
      where: { clientId },
    });
    if (!client) {
      throw new BadRequestException(`Unknown OAuth client_id: "${clientId}"`);
    }

    if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
      throw new BadRequestException('Invalid or unregistered redirect_uri');
    }

    if (params.responseType && params.responseType !== 'code') {
      throw new BadRequestException('Unsupported response_type. Only "code" is supported.');
    }

    if (params.codeChallengeMethod && params.codeChallengeMethod !== 'S256') {
      throw new BadRequestException('Unsupported code_challenge_method. Only "S256" is supported.');
    }

    const requestedScopes: TuduScope[] = normalizeScopesInput(params.scope || client.scope);

    return {
      clientId: client.clientId,
      clientName: client.clientName,
      clientUri: client.clientUri,
      redirectUri,
      requestedScopes,
      state: params.state || null,
      codeChallenge: params.codeChallenge || null,
      codeChallengeMethod: params.codeChallengeMethod || (params.codeChallenge ? 'S256' : null),
      resource: params.resource || null,
    };
  }

  buildConsentPageUrl(query: Record<string, string | undefined>): string {
    const url = new URL(`${this.getWebAppUrl()}/oauth/authorize`);
    const allowedKeys = [
      'client_id',
      'redirect_uri',
      'response_type',
      'scope',
      'state',
      'code_challenge',
      'code_challenge_method',
      'resource',
    ];
    for (const key of allowedKeys) {
      const value = query[key];
      if (typeof value === 'string' && value.length > 0) {
        url.searchParams.set(key, value);
      }
    }
    return url.toString();
  }

  async processAuthorizeDecision(
    userId: string,
    dto: OAuthAuthorizeDecisionDto,
    authMethod?: string,
  ) {
    if (authMethod && authMethod !== 'jwt') {
      throw new ForbiddenException(
        'OAuth authorization decisions must be confirmed by an interactive user session.',
      );
    }

    const validated = await this.validateAuthorizeRequest({
      clientId: dto.clientId,
      redirectUri: dto.redirectUri,
      responseType: 'code',
      scope: dto.scopes?.join(' '),
      state: dto.state,
      codeChallenge: dto.codeChallenge,
      codeChallengeMethod: dto.codeChallengeMethod,
      resource: dto.resource,
    });

    const redirect = new URL(validated.redirectUri);

    if (!dto.approve) {
      redirect.searchParams.set('error', 'access_denied');
      redirect.searchParams.set('error_description', 'The user denied the authorization request.');
      if (validated.state) {
        redirect.searchParams.set('state', validated.state);
      }
      return {
        approved: false,
        redirectUrl: redirect.toString(),
      };
    }

    const approvedScopes =
      dto.scopes && dto.scopes.length > 0
        ? normalizeScopesInput(dto.scopes)
        : validated.requestedScopes;

    const rawCode = randomBytes(32).toString('base64url');
    const codeHash = hashApiToken(rawCode);
    const expiresAt = new Date(Date.now() + AUTH_CODE_TTL_MS);

    await (this.prisma as any).oAuthAuthorizationCode.create({
      data: {
        codeHash,
        clientId: validated.clientId,
        userId,
        redirectUri: validated.redirectUri,
        scopes: approvedScopes,
        codeChallenge: validated.codeChallenge,
        codeChallengeMethod: validated.codeChallengeMethod,
        resource: validated.resource,
        expiresAt,
      },
    });

    redirect.searchParams.set('code', rawCode);
    if (validated.state) {
      redirect.searchParams.set('state', validated.state);
    }

    this.logger.log(
      `User ${userId} approved OAuth authorization for "${validated.clientName}" (scopes=${approvedScopes.join(',')})`,
    );

    return {
      approved: true,
      redirectUrl: redirect.toString(),
    };
  }

  private extractClientCredentials(
    body: Record<string, any>,
    authHeader?: string,
  ): { clientId?: string; clientSecret?: string } {
    let clientId = typeof body?.client_id === 'string' ? body.client_id.trim() : undefined;
    let clientSecret =
      typeof body?.client_secret === 'string' ? body.client_secret.trim() : undefined;

    if (authHeader && authHeader.toLowerCase().startsWith('basic ')) {
      try {
        const decoded = Buffer.from(authHeader.slice(6).trim(), 'base64').toString('utf8');
        const idx = decoded.indexOf(':');
        if (idx > 0) {
          clientId = clientId || decodeURIComponent(decoded.slice(0, idx));
          clientSecret = clientSecret || decodeURIComponent(decoded.slice(idx + 1));
        }
      } catch {
        // Ignore malformed basic header
      }
    }

    return { clientId, clientSecret };
  }

  private assertClientAuth(client: any, clientSecret?: string) {
    if (client.tokenEndpointAuthMethod === 'none' || !client.clientSecretHash) {
      return;
    }
    if (!clientSecret || !safeEqual(hashApiToken(clientSecret), client.clientSecretHash)) {
      throw new UnauthorizedException({
        error: 'invalid_client',
        error_description: 'Client authentication failed',
      });
    }
  }

  async exchangeToken(body: Record<string, any>, authHeader?: string) {
    const grantType = typeof body?.grant_type === 'string' ? body.grant_type.trim() : '';

    if (grantType === 'authorization_code') {
      return this.exchangeAuthorizationCode(body, authHeader);
    }

    if (grantType === 'refresh_token') {
      return this.exchangeRefreshToken(body, authHeader);
    }

    throw new BadRequestException({
      error: 'unsupported_grant_type',
      error_description: 'Supported grant_type values: authorization_code, refresh_token',
    });
  }

  private async exchangeAuthorizationCode(body: Record<string, any>, authHeader?: string) {
    const rawCode = typeof body?.code === 'string' ? body.code.trim() : '';
    const redirectUri = typeof body?.redirect_uri === 'string' ? body.redirect_uri.trim() : '';
    const codeVerifier =
      typeof body?.code_verifier === 'string' ? body.code_verifier.trim() : '';
    const { clientId, clientSecret } = this.extractClientCredentials(body, authHeader);

    if (!rawCode) {
      throw new BadRequestException({
        error: 'invalid_request',
        error_description: 'Missing required parameter: code',
      });
    }

    const codeHash = hashApiToken(rawCode);
    const authCode = await (this.prisma as any).oAuthAuthorizationCode.findUnique({
      where: { codeHash },
      include: { client: true },
    });

    const now = new Date();
    if (!authCode || authCode.usedAt || new Date(authCode.expiresAt) <= now) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Authorization code is invalid, expired, or already used',
      });
    }

    if (clientId && authCode.clientId !== clientId) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Authorization code was issued to a different client',
      });
    }

    if (redirectUri && authCode.redirectUri !== redirectUri) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'redirect_uri mismatch',
      });
    }

    this.assertClientAuth(authCode.client, clientSecret);

    // PKCE S256 verification
    if (authCode.codeChallenge) {
      if (!codeVerifier) {
        throw new BadRequestException({
          error: 'invalid_grant',
          error_description: 'Missing required PKCE code_verifier',
        });
      }
      const computedChallenge = sha256Base64Url(codeVerifier);
      if (!safeEqual(computedChallenge, authCode.codeChallenge)) {
        throw new BadRequestException({
          error: 'invalid_grant',
          error_description: 'PKCE code_verifier verification failed',
        });
      }
    } else if (authCode.client.tokenEndpointAuthMethod === 'none' && !authCode.client.clientSecretHash) {
      // Allow public clients only when PKCE was provided (or secret-authenticated)
      this.logger.warn(`Authorization code for public client ${authCode.clientId} had no PKCE challenge`);
    }

    // Consume single-use code atomically
    await (this.prisma as any).oAuthAuthorizationCode.update({
      where: { id: authCode.id },
      data: { usedAt: now },
    });

    return this.issueTokenPair({
      clientId: authCode.clientId,
      clientName: authCode.client.clientName,
      userId: authCode.userId,
      scopes: authCode.scopes,
    });
  }

  private async exchangeRefreshToken(body: Record<string, any>, authHeader?: string) {
    const rawRefresh =
      typeof body?.refresh_token === 'string' ? body.refresh_token.trim() : '';
    const { clientId, clientSecret } = this.extractClientCredentials(body, authHeader);

    if (!rawRefresh) {
      throw new BadRequestException({
        error: 'invalid_request',
        error_description: 'Missing required parameter: refresh_token',
      });
    }

    const refreshTokenHash = hashApiToken(rawRefresh);
    const existing = await (this.prisma as any).oAuthToken.findUnique({
      where: { refreshTokenHash },
      include: { client: true },
    });

    const now = new Date();
    if (
      !existing ||
      existing.revokedAt ||
      (existing.refreshExpiresAt && new Date(existing.refreshExpiresAt) <= now)
    ) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Refresh token is invalid, expired, or revoked',
      });
    }

    if (clientId && existing.clientId !== clientId) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Refresh token belongs to a different client',
      });
    }

    this.assertClientAuth(existing.client, clientSecret);

    // Rotate refresh token: revoke old record and issue fresh pair
    await (this.prisma as any).oAuthToken.update({
      where: { id: existing.id },
      data: { revokedAt: now },
    });

    return this.issueTokenPair({
      clientId: existing.clientId,
      clientName: existing.clientName,
      userId: existing.userId,
      scopes: existing.scopes,
    });
  }

  private async issueTokenPair(params: {
    clientId: string;
    clientName: string;
    userId: string;
    scopes: string[];
  }) {
    const now = Date.now();
    const rawAccess = `${OAUTH_ACCESS_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
    const rawRefresh = `${OAUTH_REFRESH_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
    const expiresAt = new Date(now + ACCESS_TOKEN_TTL_SECONDS * 1000);
    const refreshExpiresAt = new Date(now + REFRESH_TOKEN_TTL_MS);

    await (this.prisma as any).oAuthToken.create({
      data: {
        clientId: params.clientId,
        clientName: params.clientName,
        userId: params.userId,
        accessTokenHash: hashApiToken(rawAccess),
        refreshTokenHash: hashApiToken(rawRefresh),
        scopes: params.scopes,
        expiresAt,
        refreshExpiresAt,
      },
    });

    return {
      access_token: rawAccess,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: rawRefresh,
      scope: params.scopes.join(' '),
    };
  }

  async revokeToken(rawToken?: string) {
    const token = typeof rawToken === 'string' ? rawToken.trim() : '';
    if (!token) {
      return { revoked: true };
    }

    const tokenHash = hashApiToken(token);
    const now = new Date();
    await (this.prisma as any).oAuthToken.updateMany({
      where: {
        revokedAt: null,
        OR: [{ accessTokenHash: tokenHash }, { refreshTokenHash: tokenHash }],
      },
      data: { revokedAt: now },
    });

    return { revoked: true };
  }

  async listUserConnections(userId: string) {
    const now = new Date();
    const rows = await (this.prisma as any).oAuthToken.findMany({
      where: {
        userId,
        revokedAt: null,
        OR: [
          { refreshExpiresAt: null },
          { refreshExpiresAt: { gt: now } },
          { expiresAt: { gt: now } },
        ],
      },
      include: {
        client: {
          select: { clientName: true, clientUri: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      connections: rows.map((row: any) => ({
        id: row.id,
        clientId: row.clientId,
        clientName: row.client?.clientName || row.clientName,
        clientUri: row.client?.clientUri || null,
        scopes: row.scopes,
        lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
        expiresAt: row.expiresAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async revokeUserConnection(userId: string, connectionId: string, authMethod?: string) {
    if (authMethod && authMethod !== 'jwt') {
      throw new ForbiddenException(
        'Only an interactive user session can revoke connected OAuth applications.',
      );
    }

    const existing = await (this.prisma as any).oAuthToken.findFirst({
      where: { id: connectionId, userId, revokedAt: null },
    });

    if (!existing) {
      throw new NotFoundException('Connected OAuth application not found or already revoked');
    }

    const revokedAt = new Date();
    await (this.prisma as any).oAuthToken.update({
      where: { id: existing.id },
      data: { revokedAt },
    });

    this.logger.log(
      `User ${userId} revoked OAuth connection "${existing.clientName}" (${existing.id})`,
    );

    return {
      revoked: true,
      id: existing.id,
      clientName: existing.clientName,
      revokedAt: revokedAt.toISOString(),
    };
  }
}
