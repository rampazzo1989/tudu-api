import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard, API_TOKEN_PREFIX, hashApiToken } from './jwt-auth.guard';
import { PrismaService } from '../../../prisma/prisma.service';

describe('JwtAuthGuard (Personal API Token support)', () => {
  let guard: JwtAuthGuard;
  let mockPrisma: any;

  const rawToken = `${API_TOKEN_PREFIX}abcdefghijklmnopqrstuvwxyz123456`;

  const makeContext = (headers: Record<string, string>) => {
    const request: any = { headers };
    return {
      request,
      context: {
        switchToHttp: () => ({
          getRequest: () => request,
        }),
      } as unknown as ExecutionContext,
    };
  };

  beforeEach(() => {
    mockPrisma = {
      apiToken: {
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    guard = new JwtAuthGuard(mockPrisma as PrismaService);
  });

  it('should authenticate valid PAT via X-API-Key header', async () => {
    const future = new Date(Date.now() + 86400_000);
    mockPrisma.apiToken.findUnique.mockResolvedValue({
      id: 'tok-1',
      revokedAt: null,
      expiresAt: null,
      user: {
        id: 'user-1',
        email: 'felipe@tudu.app',
        name: 'Felipe',
        subscription: { status: 'ACTIVE', currentPeriodEndsAt: future },
      },
    });

    const { context, request } = makeContext({ 'x-api-key': rawToken });
    const allowed = await guard.canActivate(context);

    expect(allowed).toBe(true);
    expect(mockPrisma.apiToken.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tokenHash: hashApiToken(rawToken) },
      }),
    );
    expect(request.user).toEqual(
      expect.objectContaining({
        id: 'user-1',
        email: 'felipe@tudu.app',
        isPro: true,
        authMethod: 'api_token',
        apiTokenId: 'tok-1',
      }),
    );
  });

  it('should authenticate valid PAT via Authorization: Bearer tudu_pat_...', async () => {
    mockPrisma.apiToken.findUnique.mockResolvedValue({
      id: 'tok-2',
      revokedAt: null,
      expiresAt: null,
      user: {
        id: 'user-2',
        email: 'muse@tudu.app',
        name: 'Muse',
        subscription: null,
      },
    });

    const { context, request } = makeContext({ authorization: `Bearer ${rawToken}` });
    const allowed = await guard.canActivate(context);

    expect(allowed).toBe(true);
    expect(request.user.id).toBe('user-2');
    expect(request.user.isPro).toBe(false);
    expect(request.user.authMethod).toBe('api_token');
  });

  it('should reject revoked API token', async () => {
    mockPrisma.apiToken.findUnique.mockResolvedValue({
      id: 'tok-1',
      revokedAt: new Date(),
      expiresAt: null,
      user: { id: 'user-1', email: 'felipe@tudu.app' },
    });

    const { context } = makeContext({ 'x-api-key': rawToken });
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('should reject expired API token', async () => {
    mockPrisma.apiToken.findUnique.mockResolvedValue({
      id: 'tok-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() - 60_000),
      user: { id: 'user-1', email: 'felipe@tudu.app' },
    });

    const { context } = makeContext({ 'x-api-key': rawToken });
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('should reject malformed X-API-Key header', async () => {
    const { context } = makeContext({ 'x-api-key': 'invalid_key' });
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });
});
