import { Module } from '@nestjs/common';
import { RestModule } from '../rest/rest.module';
import { SubscriptionGuard } from '../../common/guards/subscription.guard';
import { McpController } from './mcp.controller';
import { McpService } from './mcp.service';

@Module({
  imports: [RestModule],
  controllers: [McpController],
  providers: [McpService, SubscriptionGuard],
  exports: [McpService],
})
export class McpModule {}
