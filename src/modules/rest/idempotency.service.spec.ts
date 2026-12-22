import { BadRequestException, ConflictException } from '@nestjs/common';
import { IdempotencyService, hashRequestPayload } from './idempotency.service';
import { PrismaService } from '../../prisma/prisma.service';

describe('IdempotencyService', () => {
  let service: IdempotencyService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      idempotencyRecord: {
        findUnique: jest.fn(),
        upsert: jest.fn(),
      },
    };
    service = new IdempotencyService(mockPrisma as PrismaService);
  });

  it('executes handler directly when no Idempotency-Key is supplied', async () => {
    const handler = jest.fn().mockResolvedValue({ id: 'task-1' });
    const res = await service.execute({
      userId: 'user-1',
      key: undefined,
      method: 'POST',
      path: '/api/v1/tasks',
      payload: { title: 'Test' },
      handler,
    });

    expect(res).toEqual({ data: { id: 'task-1' }, replayed: false });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(mockPrisma.idempotencyRecord.findUnique).not.toHaveBeenCalled();
  });

  it('stores and replays response when same key and identical payload are sent', async () => {
    const payload = { title: 'Comprar pão', listName: 'Compras' };
    const storedResponse = { id: 'task-99', title: 'Comprar pão' };

    mockPrisma.idempotencyRecord.findUnique.mockResolvedValueOnce(null);
    mockPrisma.idempotencyRecord.upsert.mockResolvedValueOnce({});

    const handler = jest.fn().mockResolvedValue(storedResponse);

    const first = await service.execute({
      userId: 'user-1',
      key: 'agent-req-123',
      method: 'POST',
      path: '/api/v1/tasks',
      payload,
      handler,
    });
    expect(first).toEqual({ data: storedResponse, replayed: false });
    expect(handler).toHaveBeenCalledTimes(1);

    mockPrisma.idempotencyRecord.findUnique.mockResolvedValueOnce({
      requestHash: hashRequestPayload({ listName: 'Compras', title: 'Comprar pão' }),
      response: storedResponse,
      expiresAt: new Date(Date.now() + 60_000),
    });

    const replay = await service.execute({
      userId: 'user-1',
      key: 'agent-req-123',
      method: 'POST',
      path: '/api/v1/tasks',
      payload: { listName: 'Compras', title: 'Comprar pão' },
      handler,
    });

    expect(replay).toEqual({ data: storedResponse, replayed: true });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('throws 409 Conflict when same key is reused with different payload', async () => {
    mockPrisma.idempotencyRecord.findUnique.mockResolvedValueOnce({
      requestHash: hashRequestPayload({ title: 'Original' }),
      response: { id: 'task-1' },
      expiresAt: new Date(Date.now() + 60_000),
    });

    await expect(
      service.execute({
        userId: 'user-1',
        key: 'dup-key',
        method: 'POST',
        path: '/api/v1/tasks',
        payload: { title: 'Different' },
        handler: jest.fn(),
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects overly long Idempotency-Key values', async () => {
    await expect(
      service.execute({
        userId: 'user-1',
        key: 'x'.repeat(129),
        method: 'POST',
        path: '/api/v1/tasks',
        payload: { title: 'A' },
        handler: jest.fn(),
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
