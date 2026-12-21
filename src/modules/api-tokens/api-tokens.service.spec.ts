import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ApiTokensService } from './api-tokens.service';
import { PrismaService } from '../../prisma/prisma.service';
import { API_TOKEN_PREFIX, hashApiToken } from '../auth/guards/jwt-auth.guard';

describe('ApiTokensService', () => {
  let service: ApiTokensService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      apiToken: {
        count: jest.fn(),
        create: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
      },
    };
    service = new ApiTokensService(mockPrisma as PrismaService);
  });

  it('should create a revocable PAT and store only its SHA-256 hash', async () => {
    mockPrisma.apiToken.count.mockResolvedValue(0);
    mockPrisma.apiToken.create.mockImplementation(({ data }: any) =>
      Promise.resolve({
        id: 'tok-1',
        ...data,
        createdAt: new Date('2026-12-21T20:00:00Z'),
      }),
    );

    const res = await service.createToken('user-1', { name: 'Muse (Meta AI)' }, 'jwt');

    expect(res.token.startsWith(API_TOKEN_PREFIX)).toBe(true);
    expect(res.tokenPrefix).toBe(res.token.slice(0, API_TOKEN_PREFIX.length + 8));
    expect(res.expiresAt).toBeNull();
    expect(mockPrisma.apiToken.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          name: 'Muse (Meta AI)',
          tokenHash: hashApiToken(res.token),
        }),
      }),
    );
  });

  it('should reject creating tokens when authenticated with an API token', async () => {
    await expect(
      service.createToken('user-1', { name: 'Nested' }, 'api_token'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('should enforce maximum active tokens per user', async () => {
    mockPrisma.apiToken.count.mockResolvedValue(20);

    await expect(
      service.createToken('user-1', { name: 'Overflow' }, 'jwt'),
    ).rejects.toThrow(BadRequestException);
  });

  it('should revoke an active token owned by the user', async () => {
    mockPrisma.apiToken.findFirst.mockResolvedValue({
      id: 'tok-1',
      name: 'Muse',
      tokenPrefix: 'tudu_pat_12345678',
    });
    mockPrisma.apiToken.update.mockResolvedValue({});

    const res = await service.revokeToken('user-1', 'tok-1', 'jwt');
    expect(res.revoked).toBe(true);
    expect(res.id).toBe('tok-1');
    expect(mockPrisma.apiToken.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'tok-1' },
        data: expect.objectContaining({ revokedAt: expect.any(Date) }),
      }),
    );
  });

  it('should throw NotFoundException when revoking unknown or already revoked token', async () => {
    mockPrisma.apiToken.findFirst.mockResolvedValue(null);

    await expect(service.revokeToken('user-1', 'missing', 'jwt')).rejects.toThrow(NotFoundException);
  });

  it('should reject revoking tokens when authenticated with an API token', async () => {
    await expect(service.revokeToken('user-1', 'tok-1', 'api_token')).rejects.toThrow(
      ForbiddenException,
    );
  });
});
