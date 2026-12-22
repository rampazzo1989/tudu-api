import { ConfigService } from '@nestjs/config';
import {
  NotificationsService,
  buildDeviceTopics,
  normalizePushLocale,
} from './notifications.service';
import { PrismaService } from '../../prisma/prisma.service';

const mockMessagingClient = {
  subscribeToTopic: jest.fn().mockResolvedValue({ successCount: 1, failureCount: 0 }),
  unsubscribeFromTopic: jest.fn().mockResolvedValue({ successCount: 1, failureCount: 0 }),
  send: jest.fn().mockResolvedValue('projects/rampazzo-tudu/messages/msg-123'),
};

jest.mock('firebase-admin/app', () => ({
  getApps: jest.fn(() => [{ name: '[DEFAULT]' }]),
  initializeApp: jest.fn(),
  applicationDefault: jest.fn(),
  cert: jest.fn(),
}));

jest.mock('firebase-admin/messaging', () => ({
  getMessaging: jest.fn(() => mockMessagingClient),
}));

describe('NotificationsService (FCM)', () => {
  let service: NotificationsService;
  let mockPrisma: any;
  let mockConfig: any;

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma = {
      deviceToken: {
        findUnique: jest.fn(),
        upsert: jest.fn(),
        delete: jest.fn(),
        count: jest.fn(),
        groupBy: jest.fn(),
      },
    };
    mockConfig = {
      get: jest.fn((key: string) => (key === 'FIREBASE_PROJECT_ID' ? 'rampazzo-tudu' : undefined)),
    };
    service = new NotificationsService(
      mockPrisma as PrismaService,
      mockConfig as ConfigService,
    );
  });

  it('should normalize locales and build expected topics', () => {
    expect(normalizePushLocale('pt-BR')).toBe('pt');
    expect(normalizePushLocale('en-US')).toBe('en');
    expect(normalizePushLocale('es-419')).toBe('es');
    expect(normalizePushLocale('it-IT')).toBe('it');
    expect(buildDeviceTopics('web', 'pt')).toEqual(['all_users', 'platform_web', 'lang_pt']);
  });

  it('should register device token and subscribe to all_users, platform, and locale topics', async () => {
    mockPrisma.deviceToken.findUnique.mockResolvedValue(null);
    mockPrisma.deviceToken.upsert.mockResolvedValue({
      id: 'dev-1',
      platform: 'web',
      locale: 'pt',
      topics: ['all_users', 'platform_web', 'lang_pt'],
    });

    const res = await service.registerDevice(
      { token: 'fcm-token-abc', platform: 'web', locale: 'pt-BR' },
      'user-1',
    );

    expect(res.registered).toBe(true);
    expect(res.topics).toEqual(['all_users', 'platform_web', 'lang_pt']);
    expect(mockMessagingClient.subscribeToTopic).toHaveBeenCalledTimes(3);
  });

  it('should unsubscribe old locale topic when user changes language', async () => {
    mockPrisma.deviceToken.findUnique.mockResolvedValue({
      id: 'dev-1',
      userId: 'user-1',
      topics: ['all_users', 'platform_android', 'lang_pt'],
    });
    mockPrisma.deviceToken.upsert.mockResolvedValue({
      id: 'dev-1',
      platform: 'android',
      locale: 'en',
      topics: ['all_users', 'platform_android', 'lang_en'],
    });

    await service.registerDevice(
      { token: 'fcm-token-abc', platform: 'android', locale: 'en-US' },
      'user-1',
    );

    expect(mockMessagingClient.subscribeToTopic).toHaveBeenCalledWith(['fcm-token-abc'], 'lang_en');
    expect(mockMessagingClient.unsubscribeFromTopic).toHaveBeenCalledWith(
      ['fcm-token-abc'],
      'lang_pt',
    );
  });

  it('should send broadcast notification to Firebase topic', async () => {
    const res = await service.sendBroadcast({
      title: '🎄 Feliz Natal!',
      body: 'Boas festas do Tudú!',
      topic: 'lang_pt',
    });

    expect(res.sent).toBe(true);
    expect(res.topic).toBe('lang_pt');
    expect(res.messageId).toBe('projects/rampazzo-tudu/messages/msg-123');
    expect(mockMessagingClient.send).toHaveBeenCalledWith(
      expect.objectContaining({
        topic: 'lang_pt',
        notification: expect.objectContaining({ title: '🎄 Feliz Natal!' }),
      }),
    );
  });
});
