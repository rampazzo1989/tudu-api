import { BadRequestException } from '@nestjs/common';
import {
  assertSafeWebhookUrl,
  signWebhookPayload,
  WebhooksService,
} from './webhooks.service';
import { PrismaService } from '../../prisma/prisma.service';

describe('WebhooksService', () => {
  let service: WebhooksService;
  let mockPrisma: any;
  const originalFetch = global.fetch;

  const now = new Date('2026-12-22T15:00:00Z');

  beforeEach(() => {
    mockPrisma = {
      webhookSubscription: {
        count: jest.fn(),
        create: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      webhookDueSoonDispatch: {
        findUnique: jest.fn(),
        create: jest.fn(),
      },
      task: {
        findMany: jest.fn(),
      },
    };
    service = new WebhooksService(mockPrisma as PrismaService);
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe('SSRF protection & HMAC signing', () => {
    it('allows public HTTPS URLs and blocks HTTP, localhost, and private/metadata IPs', () => {
      expect(assertSafeWebhookUrl('https://hooks.muse.ai/tudu')).toBe('https://hooks.muse.ai/tudu');
      expect(() => assertSafeWebhookUrl('http://hooks.muse.ai/tudu')).toThrow(BadRequestException);
      expect(() => assertSafeWebhookUrl('https://localhost/hook')).toThrow(BadRequestException);
      expect(() => assertSafeWebhookUrl('https://127.0.0.1/hook')).toThrow(BadRequestException);
      expect(() => assertSafeWebhookUrl('https://169.254.169.254/latest')).toThrow(BadRequestException);
      expect(() => assertSafeWebhookUrl('https://10.0.0.5/internal')).toThrow(BadRequestException);
      expect(() => assertSafeWebhookUrl('https://192.168.1.10/hook')).toThrow(BadRequestException);
    });

    it('produces deterministic HMAC-SHA256 signature', () => {
      const sig1 = signWebhookPayload('whsec_test', 1700000000, '{"a":1}');
      const sig2 = signWebhookPayload('whsec_test', 1700000000, '{"a":1}');
      const sig3 = signWebhookPayload('whsec_other', 1700000000, '{"a":1}');
      expect(sig1).toMatch(/^sha256=[a-f0-9]{64}$/);
      expect(sig1).toBe(sig2);
      expect(sig1).not.toBe(sig3);
    });
  });

  it('creates a signed webhook subscription and returns secret once', async () => {
    mockPrisma.webhookSubscription.count.mockResolvedValue(0);
    mockPrisma.webhookSubscription.create.mockImplementation(({ data }: any) =>
      Promise.resolve({
        id: 'wh-1',
        ...data,
        lastTriggeredAt: null,
        lastStatusCode: null,
        failureCount: 0,
        createdAt: now,
        updatedAt: now,
      }),
    );

    const created = await service.createWebhook('user-1', {
      name: 'Muse Reminders',
      url: 'https://hooks.muse.ai/tudu',
      events: ['task.created', 'task.due_soon'],
    });

    expect(created.id).toBe('wh-1');
    expect(created.secret).toMatch(/^whsec_/);
    expect(created.events).toEqual(['task.created', 'task.due_soon']);
  });

  it('delivers signed task.created event with X-Tudu-Signature header', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 200 });
    global.fetch = fetchMock as any;

    mockPrisma.webhookSubscription.findMany.mockResolvedValue([
      {
        id: 'wh-1',
        userId: 'user-1',
        url: 'https://hooks.muse.ai/tudu',
        secret: 'whsec_secret123',
        events: ['task.created'],
        isActive: true,
        failureCount: 0,
      },
    ]);
    mockPrisma.webhookSubscription.update.mockResolvedValue({});

    const count = await service.dispatchEventInternal('user-1', 'task.created', {
      id: 'task-1',
      title: '🛒 Comprar café',
    });

    expect(count).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://hooks.muse.ai/tudu');
    expect(options.headers['X-Tudu-Event']).toBe('task.created');
    expect(options.headers['X-Tudu-Signature']).toMatch(/^sha256=/);
  });

  it('dispatches task.due_soon and deduplicates already-sent reminders', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 200 });
    global.fetch = fetchMock as any;

    const soonDate = new Date(Date.now() + 15 * 60 * 1000);
    mockPrisma.webhookSubscription.findMany.mockResolvedValue([
      {
        id: 'wh-1',
        userId: 'user-1',
        url: 'https://hooks.muse.ai/due',
        secret: 'whsec_due',
        events: ['task.due_soon'],
        isActive: true,
        failureCount: 0,
      },
    ]);
    mockPrisma.task.findMany.mockResolvedValue([
      {
        id: 'task-due-1',
        userId: 'user-1',
        title: '📞 Reunião importante',
        description: null,
        listId: null,
        list: null,
        dueDate: soonDate,
        hasTime: true,
        starred: true,
      },
    ]);
    mockPrisma.webhookDueSoonDispatch.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'already-sent' });
    mockPrisma.webhookDueSoonDispatch.create.mockResolvedValue({});
    mockPrisma.webhookSubscription.update.mockResolvedValue({});

    const firstRun = await service.dispatchDueSoon(30);
    expect(firstRun.dispatched).toBe(1);
    expect(mockPrisma.webhookDueSoonDispatch.create).toHaveBeenCalledTimes(1);

    const secondRun = await service.dispatchDueSoon(30);
    expect(secondRun.dispatched).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
