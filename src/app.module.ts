import { Module, NestModule, MiddlewareConsumer } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module';
import { AiModule } from './modules/ai/ai.module';
import { SyncModule } from './modules/sync/sync.module';
import { AlexaModule } from './modules/alexa/alexa.module';
import { ApiTokensModule } from './modules/api-tokens/api-tokens.module';
import { RestModule } from './modules/rest/rest.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { McpModule } from './modules/mcp/mcp.module';
import { OAuthModule } from './modules/oauth/oauth.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';
import { HttpLoggerMiddleware } from './common/middleware/http-logger.middleware';
import { AppController } from './app.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '.env.local'],
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60000, // 1 minute
        limit: 25,  // 25 requests per minute burst protection
      },
    ]),
    PrismaModule,
    AuthModule,
    UsersModule,
    SubscriptionsModule,
    AiModule,
    SyncModule,
    AlexaModule,
    ApiTokensModule,
    RestModule,
    NotificationsModule,
    McpModule,
    OAuthModule,
    WebhooksModule,
  ],
  controllers: [AppController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(HttpLoggerMiddleware).forRoutes('*');
  }
}
