import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { OAuthService } from './oauth.service';
import { PrismaService } from '../../prisma/prisma.service';
import { hashApiToken } from '../auth/guards/jwt-auth.guard';

describe('OAuthService (OAuth 2.0 + PKCE + DCR)', () => {
  let service: OAuthService;
  let mockPrisma: any;
  let mockConfig: any;

  const now = new Date('2026-12-22T14:00:00Z');

  beforeEach(() => {
    mockPrisma = {
      oAuthClient: {
        create: jest.fn(),
        findUnique: jest.fn(),
      },
      oAuthAuthorizationCode: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      oAuthToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
    };
    mockConfig = {
      get: jest.fn((key: string) => {
        if (key === 'WEB_APP_URL') return 'https://tudu-web.web.app';
        return undefined;
      }),
    };

    service = new OAuthService(
      mockPrisma as PrismaService,
      mockConfig as ConfigService,
    );
  });

  it('registers dynamic MCP client (RFC 7591) with HTTPS or localhost redirect URI', async () => {
    mockPrisma.oAuthClient.create.mockImplementation(({ data }: any) =>
      Promise.resolve({ ...data, createdAt: now, updatedAt: now }),
    );

    const registered = await service.registerClient({
      client_name: 'Muse AI',
      client_uri: 'https://muse.meta.ai',
      redirect_uris: ['https://muse.meta.ai/oauth/callback'],
      token_endpoint_auth_method: 'none',
      scope: 'tasks:read tasks:write',
    });

    expect(registered.client_id).toMatch(/^tudu_client_/);
    expect(registered.client_secret).toBeUndefined();
    expect(registered.client_name).toBe('Muse AI');
    expect(registered.scope).toBe('tasks:read tasks:write');
  });

  it('rejects unsafe redirect_uris during dynamic client registration', async () => {
    await expect(
      service.registerClient({
        client_name: 'Evil',
        redirect_uris: ['http://evil.example.com/callback'],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('approves authorization code and exchanges it with valid PKCE S256 verifier', async () => {
    const codeVerifier = 'my-super-secret-pkce-verifier-string-1234567890';
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');

    const clientRecord = {
      clientId: 'tudu_client_muse',
      clientName: 'Muse',
      clientUri: 'https://muse.meta.ai',
      redirectUris: ['https://muse.meta.ai/callback'],
      scope: 'tasks:read tasks:write',
      tokenEndpointAuthMethod: 'none',
      clientSecretHash: null,
    };

    mockPrisma.oAuthClient.findUnique.mockResolvedValue(clientRecord);
    let storedCodeHash = '';
    mockPrisma.oAuthAuthorizationCode.create.mockImplementation(({ data }: any) => {
      storedCodeHash = data.codeHash;
      return Promise.resolve({ id: 'code-1', ...data });
    });

    const decision = await service.processAuthorizeDecision(
      'user-1',
      {
        approve: true,
        clientId: 'tudu_client_muse',
        redirectUri: 'https://muse.meta.ai/callback',
        scopes: ['tasks:read'],
        state: 'xyz-state',
        codeChallenge,
        codeChallengeMethod: 'S256',
      },
      'jwt',
    );

    expect(decision.approved).toBe(true);
    const redirectUrl = new URL(decision.redirectUrl);
    const rawCode = redirectUrl.searchParams.get('code')!;
    expect(rawCode).toBeTruthy();
    expect(redirectUrl.searchParams.get('state')).toBe('xyz-state');
    expect(hashApiToken(rawCode)).toBe(storedCodeHash);

    // Exchange code with valid verifier
    mockPrisma.oAuthAuthorizationCode.findUnique.mockResolvedValue({
      id: 'code-1',
      codeHash: storedCodeHash,
      clientId: 'tudu_client_muse',
      userId: 'user-1',
      redirectUri: 'https://muse.meta.ai/callback',
      scopes: ['tasks:read'],
      codeChallenge,
      codeChallengeMethod: 'S256',
      usedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      client: clientRecord,
    });
    mockPrisma.oAuthAuthorizationCode.update.mockResolvedValue({});
    mockPrisma.oAuthToken.create.mockResolvedValue({});

    const tokenRes = await service.exchangeToken({
      grant_type: 'authorization_code',
      code: rawCode,
      client_id: 'tudu_client_muse',
      redirect_uri: 'https://muse.meta.ai/callback',
      code_verifier: codeVerifier,
    });

    expect(tokenRes.access_token).toMatch(/^tudu_oat_/);
    expect(tokenRes.refresh_token).toMatch(/^tudu_ort_/);
    expect(tokenRes.token_type).toBe('Bearer');
    expect(tokenRes.scope).toBe('tasks:read');
  });

  it('rejects token exchange when PKCE code_verifier does not match', async () => {
    const codeChallenge = createHash('sha256').update('correct-verifier').digest('base64url');
    mockPrisma.oAuthAuthorizationCode.findUnique.mockResolvedValue({
      id: 'code-1',
      clientId: 'tudu_client_muse',
      userId: 'user-1',
      redirectUri: 'https://muse.meta.ai/callback',
      scopes: ['tasks:read'],
      codeChallenge,
      codeChallengeMethod: 'S256',
      usedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      client: {
        clientId: 'tudu_client_muse',
        clientName: 'Muse',
        tokenEndpointAuthMethod: 'none',
        clientSecretHash: null,
      },
    });

    await expect(
      service.exchangeToken({
        grant_type: 'authorization_code',
        code: 'some-code',
        client_id: 'tudu_client_muse',
        redirect_uri: 'https://muse.meta.ai/callback',
        code_verifier: 'wrong-verifier',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rotates refresh token and revokes previous token record', async () => {
    mockPrisma.oAuthToken.findUnique.mockResolvedValue({
      id: 'tok-old',
      clientId: 'tudu_client_muse',
      clientName: 'Muse',
      userId: 'user-1',
      scopes: ['tasks:read', 'tasks:write'],
      revokedAt: null,
      refreshExpiresAt: new Date(Date.now() + 86_400_000),
      client: {
        clientId: 'tudu_client_muse',
        tokenEndpointAuthMethod: 'none',
        clientSecretHash: null,
      },
    });
    mockPrisma.oAuthToken.update.mockResolvedValue({});
    mockPrisma.oAuthToken.create.mockResolvedValue({});

    const refreshed = await service.exchangeToken({
      grant_type: 'refresh_token',
      refresh_token: 'tudu_ort_oldtoken',
      client_id: 'tudu_client_muse',
    });

    expect(refreshed.access_token).toMatch(/^tudu_oat_/);
    expect(mockPrisma.oAuthToken.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'tok-old' },
        data: expect.objectContaining({ revokedAt: expect.any(Date) }),
      }),
    );
  });

  it('prevents non-JWT sessions from revoking connected OAuth applications', async () => {
    await expect(
      service.revokeUserConnection('user-1', 'conn-1', 'oauth'),
    ).rejects.toThrow(ForbiddenException);
  });
});
