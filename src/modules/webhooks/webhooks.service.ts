import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHmac, randomBytes, randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateWebhookDto,
  UpdateWebhookDto,
  WEBHOOK_EVENTS,
  WebhookEventType,
} from './dto/webhooks.dto';

const MAX_WEBHOOKS_PER_USER = 10;
const MAX_CONSECUTIVE_FAILURES = 10;
const DELIVERY_TIMEOUT_MS = 5000;

function isPrivateOrForbiddenHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  // IPv4 private / loopback / link-local / metadata ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  }

  // IPv6 ULA / link-local
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
    return true;
  }

  return false;
}

export function assertSafeWebhookUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new BadRequestException('Invalid webhook URL format');
  }

  if (parsed.protocol !== 'https:') {
    throw new BadRequestException('Webhook URL must use HTTPS');
  }

  if (!parsed.hostname || isPrivateOrForbiddenHost(parsed.hostname)) {
    throw new BadRequestException(
      'Webhook URL host is not allowed (must be a public HTTPS endpoint)',
    );
  }

  return parsed.toString();
}

export function signWebhookPayload(
  secret: string,
  timestampSeconds: number,
  rawBody: string,
): string {
  const mac = createHmac('sha256', secret)
    .update(`${timestampSeconds}.${rawBody}`)
    .digest('hex');
  return `sha256=${mac}`;
}

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(private readonly prisma: PrismaService) {}

  private serializeWebhook(row: any) {
    return {
      id: row.id,
      name: row.name,
      url: row.url,
      secretPreview: `${String(row.secret || '').slice(0, 12)}••••••••`,
      events: row.events,
      isActive: row.isActive,
      lastTriggeredAt: row.lastTriggeredAt ? row.lastTriggeredAt.toISOString() : null,
      lastStatusCode: row.lastStatusCode ?? null,
      failureCount: row.failureCount ?? 0,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listWebhooks(userId: string) {
    const rows = await (this.prisma as any).webhookSubscription.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    return {
      webhooks: rows.map((r: any) => this.serializeWebhook(r)),
      total: rows.length,
    };
  }

  async createWebhook(userId: string, dto: CreateWebhookDto) {
    const count = await (this.prisma as any).webhookSubscription.count({
      where: { userId },
    });
    if (count >= MAX_WEBHOOKS_PER_USER) {
      throw new BadRequestException(
        `Maximum limit of ${MAX_WEBHOOKS_PER_USER} webhook subscriptions reached.`,
      );
    }

    const safeUrl = assertSafeWebhookUrl(dto.url);
    const events =
      dto.events && dto.events.length > 0
        ? Array.from(new Set(dto.events))
        : [...WEBHOOK_EVENTS];
    const secret = `whsec_${randomBytes(24).toString('hex')}`;

    const created = await (this.prisma as any).webhookSubscription.create({
      data: {
        userId,
        name: dto.name.trim(),
        url: safeUrl,
        secret,
        events,
        isActive: true,
      },
    });

    this.logger.log(`Created webhook "${created.name}" (${created.id}) for user ${userId}`);

    return {
      ...this.serializeWebhook(created),
      secret,
      warning:
        'Store this signing secret securely to verify X-Tudu-Signature headers. It will not be shown again.',
    };
  }

  async updateWebhook(userId: string, webhookId: string, dto: UpdateWebhookDto) {
    const existing = await (this.prisma as any).webhookSubscription.findFirst({
      where: { id: webhookId, userId },
    });
    if (!existing) {
      throw new NotFoundException(`Webhook "${webhookId}" not found`);
    }

    const data: any = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.url !== undefined) data.url = assertSafeWebhookUrl(dto.url);
    if (dto.events !== undefined) data.events = Array.from(new Set(dto.events));
    if (dto.isActive !== undefined) {
      data.isActive = dto.isActive;
      if (dto.isActive) {
        data.failureCount = 0;
      }
    }

    const updated = await (this.prisma as any).webhookSubscription.update({
      where: { id: existing.id },
      data,
    });

    return this.serializeWebhook(updated);
  }

  async deleteWebhook(userId: string, webhookId: string) {
    const existing = await (this.prisma as any).webhookSubscription.findFirst({
      where: { id: webhookId, userId },
    });
    if (!existing) {
      throw new NotFoundException(`Webhook "${webhookId}" not found`);
    }

    await (this.prisma as any).webhookSubscription.delete({
      where: { id: existing.id },
    });

    return {
      deleted: true,
      id: existing.id,
      deletedAt: new Date().toISOString(),
    };
  }

  async testWebhook(userId: string, webhookId: string) {
    const sub = await (this.prisma as any).webhookSubscription.findFirst({
      where: { id: webhookId, userId },
    });
    if (!sub) {
      throw new NotFoundException(`Webhook "${webhookId}" not found`);
    }

    return this.deliverToSubscription(sub, 'webhook.test', {
      message: 'Test event from Tudú Webhooks',
      webhookId: sub.id,
      events: sub.events,
    }, 0);
  }

  /**
   * Emits a task webhook event asynchronously to all matching active subscriptions for the user.
   * Never throws into caller flows.
   */
  emitTaskEvent(
    userId: string,
    event: WebhookEventType,
    taskPayload: Record<string, any>,
  ): void {
    const webhookModel = (this.prisma as any)?.webhookSubscription;
    if (!webhookModel) return;

    this.dispatchEventInternal(userId, event, taskPayload).catch(err => {
      this.logger.warn(`Webhook dispatch error (${event} for ${userId}): ${err?.message || err}`);
    });
  }

  async dispatchEventInternal(
    userId: string,
    event: WebhookEventType,
    data: Record<string, any>,
  ): Promise<number> {
    const subs = await (this.prisma as any).webhookSubscription.findMany({
      where: {
        userId,
        isActive: true,
        events: { has: event },
      },
    });

    if (!subs || subs.length === 0) {
      return 0;
    }

    await Promise.allSettled(
      subs.map((sub: any) => this.deliverToSubscription(sub, event, data, 1)),
    );
    return subs.length;
  }

  /**
   * Scans pending timed tasks due within the next `windowMinutes` across users with active
   * `task.due_soon` webhook subscriptions, deduplicating via WebhookDueSoonDispatch.
   */
  async dispatchDueSoon(windowMinutes = 30) {
    const now = new Date();
    const upperBound = new Date(now.getTime() + windowMinutes * 60 * 1000);

    const subscriptions = await (this.prisma as any).webhookSubscription.findMany({
      where: {
        isActive: true,
        events: { has: 'task.due_soon' },
      },
    });

    if (!subscriptions || subscriptions.length === 0) {
      return { checkedUsers: 0, matchedTasks: 0, dispatched: 0 };
    }

    const userIds = Array.from(new Set(subscriptions.map((s: any) => s.userId))) as string[];
    const tasks = await this.prisma.task.findMany({
      where: {
        userId: { in: userIds },
        deletedAt: null,
        isArchived: false,
        done: false,
        hasTime: true,
        dueDate: {
          gte: now,
          lte: upperBound,
        },
      },
      include: { list: { select: { id: true, name: true } } },
    });

    let dispatched = 0;

    for (const task of tasks) {
      if (!task.dueDate) continue;
      const userSubs = subscriptions.filter((s: any) => s.userId === task.userId);
      const minutesRemaining = Math.max(
        0,
        Math.round((task.dueDate.getTime() - now.getTime()) / 60000),
      );

      for (const sub of userSubs) {
        const alreadySent = await (this.prisma as any).webhookDueSoonDispatch.findUnique({
          where: {
            subscriptionId_taskId_dueDate: {
              subscriptionId: sub.id,
              taskId: task.id,
              dueDate: task.dueDate,
            },
          },
        });

        if (alreadySent) continue;

        const result = await this.deliverToSubscription(
          sub,
          'task.due_soon',
          {
            id: task.id,
            title: task.title,
            description: task.description ?? null,
            listId: task.listId ?? null,
            listName: task.list?.name ?? null,
            dueDate: task.dueDate.toISOString(),
            hasTime: task.hasTime,
            starred: task.starred,
            minutesRemaining,
          },
          1,
        );

        if (result.delivered) {
          dispatched++;
          await (this.prisma as any).webhookDueSoonDispatch
            .create({
              data: {
                subscriptionId: sub.id,
                taskId: task.id,
                dueDate: task.dueDate,
              },
            })
            .catch(() => {});
        }
      }
    }

    return {
      checkedUsers: userIds.length,
      matchedTasks: tasks.length,
      dispatched,
      windowMinutes,
      checkedAt: now.toISOString(),
    };
  }

  private async deliverToSubscription(
    sub: any,
    event: string,
    data: Record<string, any>,
    retriesLeft: number,
  ): Promise<{ delivered: boolean; statusCode: number | null; latencyMs: number; error: string | null }> {
    const deliveryId = randomUUID();
    const timestamp = Math.floor(Date.now() / 1000);
    const bodyObject = {
      id: deliveryId,
      event,
      createdAt: new Date(timestamp * 1000).toISOString(),
      data,
    };
    const rawBody = JSON.stringify(bodyObject);
    const signature = signWebhookPayload(sub.secret, timestamp, rawBody);

    const start = Date.now();
    let statusCode: number | null = null;
    let errorMsg: string | null = null;
    let delivered = false;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);

      try {
        const response = await fetch(sub.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Tudu-Webhooks/1.0',
            'X-Tudu-Event': event,
            'X-Tudu-Delivery': deliveryId,
            'X-Tudu-Timestamp': String(timestamp),
            'X-Tudu-Signature': signature,
          },
          body: rawBody,
          signal: controller.signal,
        });

        statusCode = response.status;
        delivered = response.ok;
        if (!response.ok) {
          errorMsg = `HTTP ${response.status}`;
        }
      } finally {
        clearTimeout(timeout);
      }
    } catch (err: any) {
      errorMsg = err?.name === 'AbortError' ? 'Request timed out (5s)' : err?.message || 'Network error';
    }

    const latencyMs = Date.now() - start;

    if (!delivered && retriesLeft > 0 && (statusCode === null || statusCode >= 500)) {
      await new Promise(resolve => setTimeout(resolve, 400));
      return this.deliverToSubscription(sub, event, data, retriesLeft - 1);
    }

    const nextFailureCount = delivered ? 0 : (sub.failureCount || 0) + 1;
    const shouldDeactivate = !delivered && nextFailureCount >= MAX_CONSECUTIVE_FAILURES;

    await (this.prisma as any).webhookSubscription
      .update({
        where: { id: sub.id },
        data: {
          lastTriggeredAt: new Date(),
          lastStatusCode: statusCode,
          failureCount: nextFailureCount,
          ...(shouldDeactivate ? { isActive: false } : {}),
        },
      })
      .catch(() => {});

    return {
      delivered,
      statusCode,
      latencyMs,
      error: errorMsg,
    };
  }
}
