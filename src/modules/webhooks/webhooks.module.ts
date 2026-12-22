import { Global, Module } from '@nestjs/common';
import { SubscriptionGuard } from '../../common/guards/subscription.guard';
import { ScopesGuard } from '../../common/scopes/scopes.guard';
import { WebhooksController } from './webhooks.controller';
import { WebhooksService } from './webhooks.service';

@Global()
@Module({
  controllers: [WebhooksController],
  providers: [WebhooksService, SubscriptionGuard, ScopesGuard],
  exports: [WebhooksService],
})
export class WebhooksModule {}
