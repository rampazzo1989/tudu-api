import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
} from 'firebase-admin/app';
import { getMessaging, Message, Messaging } from 'firebase-admin/messaging';
import { PrismaService } from '../../prisma/prisma.service';
import {
  BroadcastNotificationDto,
  RegisterDeviceTokenDto,
} from './dto/notifications.dto';

const SUPPORTED_LOCALES = ['pt', 'en', 'es', 'it'] as const;
type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export function normalizePushLocale(raw?: string): SupportedLocale {
  const clean = (raw || 'pt').toLowerCase().trim();
  if (clean.startsWith('en')) return 'en';
  if (clean.startsWith('es')) return 'es';
  if (clean.startsWith('it')) return 'it';
  return 'pt';
}

export function buildDeviceTopics(
  platform: 'android' | 'ios' | 'web',
  locale: SupportedLocale,
): string[] {
  return ['all_users', `platform_${platform}`, `lang_${locale}`];
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private firebaseReady = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    this.initFirebaseAdmin();
  }

  private initFirebaseAdmin() {
    try {
      if (getApps().length > 0) {
        this.firebaseReady = true;
        return;
      }

      const projectId =
        this.configService.get<string>('FIREBASE_PROJECT_ID') ||
        this.configService.get<string>('GOOGLE_CLOUD_PROJECT') ||
        'rampazzo-tudu';

      const serviceAccountJson = this.configService.get<string>(
        'FIREBASE_SERVICE_ACCOUNT_JSON',
      );

      if (serviceAccountJson) {
        const parsed = JSON.parse(serviceAccountJson);
        initializeApp({
          credential: cert(parsed),
          projectId: parsed.project_id || projectId,
        });
      } else {
        initializeApp({
          credential: applicationDefault(),
          projectId,
        });
      }

      this.firebaseReady = true;
      this.logger.log(`Firebase Admin initialized for project "${projectId}"`);
    } catch (err: any) {
      this.firebaseReady = false;
      this.logger.warn(`Firebase Admin initialization deferred/unavailable: ${err?.message}`);
    }
  }

  private getMessagingClient(): Messaging | null {
    if (!this.firebaseReady || getApps().length === 0) {
      return null;
    }
    return getMessaging();
  }

  async registerDevice(
    dto: RegisterDeviceTokenDto,
    userId?: string | null,
  ) {
    const locale = normalizePushLocale(dto.locale);
    const targetTopics = buildDeviceTopics(dto.platform, locale);

    const existing = await this.prisma.deviceToken.findUnique({
      where: { token: dto.token },
    });

    const previousTopics = existing?.topics || [];
    const topicsToSubscribe = targetTopics.filter(t => !previousTopics.includes(t));
    const topicsToUnsubscribe = previousTopics.filter(t => !targetTopics.includes(t));

    const messaging = this.getMessagingClient();
    if (messaging) {
      for (const topic of topicsToSubscribe) {
        try {
          await messaging.subscribeToTopic([dto.token], topic);
        } catch (err: any) {
          this.logger.warn(`Failed to subscribe token to topic "${topic}": ${err?.message}`);
        }
      }
      for (const topic of topicsToUnsubscribe) {
        try {
          await messaging.unsubscribeFromTopic([dto.token], topic);
        } catch (err: any) {
          this.logger.warn(`Failed to unsubscribe token from topic "${topic}": ${err?.message}`);
        }
      }
    }

    const record = await this.prisma.deviceToken.upsert({
      where: { token: dto.token },
      update: {
        userId: userId ?? existing?.userId ?? null,
        platform: dto.platform,
        locale,
        topics: targetTopics,
      },
      create: {
        userId: userId ?? null,
        token: dto.token,
        platform: dto.platform,
        locale,
        topics: targetTopics,
      },
    });

    return {
      registered: true,
      id: record.id,
      platform: record.platform,
      locale: record.locale,
      topics: record.topics,
    };
  }

  async unregisterDevice(token: string) {
    const existing = await this.prisma.deviceToken.findUnique({
      where: { token },
    });

    if (!existing) {
      return { unregistered: true };
    }

    const messaging = this.getMessagingClient();
    if (messaging && existing.topics.length > 0) {
      for (const topic of existing.topics) {
        try {
          await messaging.unsubscribeFromTopic([token], topic);
        } catch (err: any) {
          this.logger.warn(`Failed to unsubscribe token from "${topic}": ${err?.message}`);
        }
      }
    }

    await this.prisma.deviceToken.delete({ where: { id: existing.id } });
    return { unregistered: true };
  }

  async sendBroadcast(dto: BroadcastNotificationDto) {
    const messaging = this.getMessagingClient();
    if (!messaging) {
      throw new ServiceUnavailableException('Firebase Cloud Messaging is not initialized');
    }

    const topic = (dto.topic || 'all_users').trim();
    const link = dto.clickActionUrl || 'https://tudu-web.web.app';

    const stringData: Record<string, string> = {
      type: 'announcement',
      topic,
      clickActionUrl: link,
      ...(dto.data || {}),
    };

    const message: Message = {
      topic,
      notification: {
        title: dto.title,
        body: dto.body,
        ...(dto.imageUrl ? { imageUrl: dto.imageUrl } : {}),
      },
      data: stringData,
      android: {
        priority: 'high',
        notification: {
          channelId: 'tudus-announcements',
          sound: 'default',
        },
      },
      apns: {
        payload: {
          aps: {
            sound: 'default',
          },
        },
      },
      webpush: {
        notification: {
          title: dto.title,
          body: dto.body,
          icon: '/logo.svg',
          badge: '/favicon.svg',
          ...(dto.imageUrl ? { image: dto.imageUrl } : {}),
        },
        fcmOptions: {
          link,
        },
      },
    };

    const messageId = await messaging.send(message);
    this.logger.log(`Broadcast sent to topic "${topic}" (messageId=${messageId})`);

    return {
      sent: true,
      topic,
      messageId,
    };
  }

  async getStats() {
    const [total, byPlatform, byLocale] = await Promise.all([
      this.prisma.deviceToken.count(),
      this.prisma.deviceToken.groupBy({
        by: ['platform'],
        _count: { _all: true },
      }),
      this.prisma.deviceToken.groupBy({
        by: ['locale'],
        _count: { _all: true },
      }),
    ]);

    return {
      totalDevices: total,
      byPlatform: Object.fromEntries(byPlatform.map(p => [p.platform, p._count._all])),
      byLocale: Object.fromEntries(byLocale.map(l => [l.locale, l._count._all])),
      availableTopics: [
        'all_users',
        'platform_android',
        'platform_ios',
        'platform_web',
        'lang_pt',
        'lang_en',
        'lang_es',
        'lang_it',
      ],
    };
  }
}
