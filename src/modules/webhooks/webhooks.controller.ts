import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { SubscriptionGuard } from '../../common/guards/subscription.guard';
import { ScopesGuard } from '../../common/scopes/scopes.guard';
import { RequireScopes } from '../../common/scopes/require-scopes.decorator';
import { CurrentUser, CurrentUserData } from '../../common/decorators/current-user.decorator';
import { DeleteResponseDto } from '../rest/dto/responses.dto';
import { WebhooksService } from './webhooks.service';
import {
  CreateWebhookDto,
  DispatchDueSoonDto,
  UpdateWebhookDto,
  WebhookCreatedResponseDto,
  WebhookListResponseDto,
  WebhookResponseDto,
  WebhookTestResponseDto,
} from './dto/webhooks.dto';

@ApiTags('Webhooks')
@Controller('api/v1/webhooks')
export class WebhooksController {
  constructor(
    private readonly webhooksService: WebhooksService,
    private readonly configService: ConfigService,
  ) {}

  private assertAdminSecret(adminSecret?: string) {
    const expected =
      this.configService.get<string>('PUSH_ADMIN_SECRET') ||
      this.configService.get<string>('JWT_SECRET');
    if (!expected || !adminSecret || adminSecret !== expected) {
      throw new UnauthorizedException('Invalid admin secret');
    }
  }

  @Get()
  @UseGuards(JwtAuthGuard, SubscriptionGuard, ScopesGuard)
  @RequireScopes('tasks:read')
  @ApiBearerAuth()
  @ApiSecurity('api-key')
  @ApiOperation({ summary: 'List webhook subscriptions for the authenticated user' })
  @ApiOkResponse({ type: WebhookListResponseDto })
  listWebhooks(@CurrentUser() user: CurrentUserData) {
    return this.webhooksService.listWebhooks(user.id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, SubscriptionGuard, ScopesGuard)
  @RequireScopes('tasks:write')
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth()
  @ApiSecurity('api-key')
  @ApiOperation({
    summary: 'Create a signed HTTPS webhook subscription (task.created, task.completed, task.due_soon)',
  })
  @ApiCreatedResponse({ type: WebhookCreatedResponseDto })
  createWebhook(@CurrentUser() user: CurrentUserData, @Body() dto: CreateWebhookDto) {
    return this.webhooksService.createWebhook(user.id, dto);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, SubscriptionGuard, ScopesGuard)
  @RequireScopes('tasks:write')
  @ApiBearerAuth()
  @ApiSecurity('api-key')
  @ApiOperation({ summary: 'Update a webhook subscription (name, url, events, isActive)' })
  @ApiOkResponse({ type: WebhookResponseDto })
  updateWebhook(
    @CurrentUser() user: CurrentUserData,
    @Param('id') id: string,
    @Body() dto: UpdateWebhookDto,
  ) {
    return this.webhooksService.updateWebhook(user.id, id, dto);
  }

  @Post(':id/test')
  @UseGuards(JwtAuthGuard, SubscriptionGuard, ScopesGuard)
  @RequireScopes('tasks:write')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiSecurity('api-key')
  @ApiOperation({ summary: 'Send a live signed webhook.test delivery to verify endpoint reachability' })
  @ApiOkResponse({ type: WebhookTestResponseDto })
  testWebhook(@CurrentUser() user: CurrentUserData, @Param('id') id: string) {
    return this.webhooksService.testWebhook(user.id, id);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, SubscriptionGuard, ScopesGuard)
  @RequireScopes('tasks:write')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiSecurity('api-key')
  @ApiOperation({ summary: 'Delete a webhook subscription' })
  @ApiOkResponse({ type: DeleteResponseDto })
  deleteWebhook(@CurrentUser() user: CurrentUserData, @Param('id') id: string) {
    return this.webhooksService.deleteWebhook(user.id, id);
  }

  @Post('dispatch-due-soon')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Trigger due-soon webhook scan (Cloud Scheduler endpoint, requires X-Admin-Secret)',
  })
  dispatchDueSoon(
    @Headers('x-admin-secret') adminSecret?: string,
    @Body() dto?: DispatchDueSoonDto,
  ) {
    this.assertAdminSecret(adminSecret);
    return this.webhooksService.dispatchDueSoon(dto?.windowMinutes ?? 30);
  }
}
