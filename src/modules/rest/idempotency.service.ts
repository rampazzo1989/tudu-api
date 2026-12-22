import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_KEY_LENGTH = 128;

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(item => stableStringify(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

export function hashRequestPayload(payload: unknown): string {
  return createHash('sha256').update(stableStringify(payload)).digest('hex');
}

export interface IdempotentExecutionResult<T> {
  data: T;
  replayed: boolean;
}

@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async execute<T>(params: {
    userId: string;
    key?: string | null;
    method: string;
    path: string;
    payload: unknown;
    statusCode?: number;
    handler: () => Promise<T>;
  }): Promise<IdempotentExecutionResult<T>> {
    const rawKey = typeof params.key === 'string' ? params.key.trim() : '';
    if (!rawKey) {
      return { data: await params.handler(), replayed: false };
    }

    if (rawKey.length > MAX_KEY_LENGTH) {
      throw new BadRequestException(
        `Idempotency-Key must be at most ${MAX_KEY_LENGTH} characters`,
      );
    }

    const method = params.method.toUpperCase();
    const requestHash = hashRequestPayload(params.payload);
    const now = new Date();

    const idempotencyModel = (this.prisma as any).idempotencyRecord;
    if (!idempotencyModel) {
      return { data: await params.handler(), replayed: false };
    }

    const existing = await idempotencyModel.findUnique({
      where: {
        userId_method_path_key: {
          userId: params.userId,
          method,
          path: params.path,
          key: rawKey,
        },
      },
    });

    if (existing && new Date(existing.expiresAt) > now) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictException(
          'Idempotency-Key was already used with a different request payload',
        );
      }
      return {
        data: existing.response as T,
        replayed: true,
      };
    }

    const result = await params.handler();
    const expiresAt = new Date(now.getTime() + IDEMPOTENCY_TTL_MS);

    try {
      await idempotencyModel.upsert({
        where: {
          userId_method_path_key: {
            userId: params.userId,
            method,
            path: params.path,
            key: rawKey,
          },
        },
        update: {
          requestHash,
          statusCode: params.statusCode ?? 201,
          response: result as any,
          expiresAt,
        },
        create: {
          userId: params.userId,
          key: rawKey,
          method,
          path: params.path,
          requestHash,
          statusCode: params.statusCode ?? 201,
          response: result as any,
          expiresAt,
        },
      });
    } catch (err: any) {
      // Handle rare concurrent duplicate insert gracefully
      if (err?.code === 'P2002') {
        const winner = await idempotencyModel.findUnique({
          where: {
            userId_method_path_key: {
              userId: params.userId,
              method,
              path: params.path,
              key: rawKey,
            },
          },
        });
        if (winner && winner.requestHash === requestHash) {
          return { data: winner.response as T, replayed: true };
        }
      }
    }

    return { data: result, replayed: false };
  }
}
