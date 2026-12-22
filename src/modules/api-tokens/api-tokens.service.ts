import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { API_TOKEN_PREFIX, hashApiToken } from '../auth/guards/jwt-auth.guard';
import { normalizeScopesInput } from '../../common/scopes/scopes.constants';
import { CreateApiTokenDto } from './dto/create-api-token.dto';

const MAX_ACTIVE_TOKENS_PER_USER = 20;

@Injectable()
export class ApiTokensService {
  private readonly logger = new Logger(ApiTokensService.name);

  constructor(private readonly prisma: PrismaService) {}

  async createToken(userId: string, dto: CreateApiTokenDto, authMethod?: string) {
    if (authMethod === 'api_token' || authMethod === 'oauth') {
      throw new ForbiddenException(
        'API/OAuth tokens cannot create new API tokens. Authenticate with a user session JWT.',
      );
    }

    const activeCount = await this.prisma.apiToken.count({
      where: {
        userId,
        revokedAt: null,
      },
    });

    if (activeCount >= MAX_ACTIVE_TOKENS_PER_USER) {
      throw new BadRequestException(
        `Maximum limit of ${MAX_ACTIVE_TOKENS_PER_USER} active API tokens reached. Revoke an unused token first.`,
      );
    }

    const rawSecret = randomBytes(32).toString('base64url');
    const rawToken = `${API_TOKEN_PREFIX}${rawSecret}`;
    const tokenHash = hashApiToken(rawToken);
    const tokenPrefix = rawToken.slice(0, API_TOKEN_PREFIX.length + 8);

    const expiresAt = dto.expiresInDays
      ? new Date(Date.now() + dto.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

    const scopes = dto.scopes ? normalizeScopesInput(dto.scopes) : ['tasks:read', 'tasks:write'];

    const record = await this.prisma.apiToken.create({
      data: {
        userId,
        name: dto.name.trim(),
        tokenPrefix,
        tokenHash,
        scopes,
        expiresAt,
      },
    });

    this.logger.log(`Created API token "${record.name}" (${record.tokenPrefix}...) for user ${userId}`);

    return {
      id: record.id,
      name: record.name,
      token: rawToken,
      tokenPrefix: record.tokenPrefix,
      scopes: record.scopes,
      expiresAt: record.expiresAt,
      createdAt: record.createdAt,
      warning: 'Store this token securely. It will not be shown again.',
    };
  }

  async listTokens(userId: string) {
    const tokens = await this.prisma.apiToken.findMany({
      where: {
        userId,
        revokedAt: null,
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        tokenPrefix: true,
        scopes: true,
        lastUsedAt: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    return { tokens };
  }

  async revokeToken(userId: string, tokenId: string, authMethod?: string) {
    if (authMethod === 'api_token' || authMethod === 'oauth') {
      throw new ForbiddenException(
        'API/OAuth tokens cannot revoke API tokens. Authenticate with a user session JWT.',
      );
    }

    const token = await this.prisma.apiToken.findFirst({
      where: {
        id: tokenId,
        userId,
        revokedAt: null,
      },
    });

    if (!token) {
      throw new NotFoundException('API token not found or already revoked');
    }

    const revokedAt = new Date();
    await this.prisma.apiToken.update({
      where: { id: token.id },
      data: { revokedAt },
    });

    this.logger.log(`Revoked API token "${token.name}" (${token.tokenPrefix}...) for user ${userId}`);

    return {
      revoked: true,
      id: token.id,
      revokedAt,
    };
  }
}
