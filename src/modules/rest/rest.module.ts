import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { SubscriptionGuard } from '../../common/guards/subscription.guard';
import { ScopesGuard } from '../../common/scopes/scopes.guard';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';
import { ListsController } from './lists.controller';
import { ListsService } from './lists.service';
import { CountersController } from './counters.controller';
import { CountersService } from './counters.service';
import { IdempotencyService } from './idempotency.service';

@Module({
  imports: [AiModule],
  controllers: [TasksController, ListsController, CountersController],
  providers: [
    TasksService,
    ListsService,
    CountersService,
    IdempotencyService,
    SubscriptionGuard,
    ScopesGuard,
  ],
  exports: [TasksService, ListsService, CountersService, IdempotencyService],
})
export class RestModule {}
