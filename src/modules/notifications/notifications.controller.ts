import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotificationsService } from './notifications.service';
import {
  BroadcastNotificationDto,
  RegisterDeviceTokenDto,
  UnregisterDeviceTokenDto,
} from './dto/notifications.dto';

@ApiTags('Notifications (FCM Push)')
@Controller('api/v1/notifications')
export class NotificationsController {
  constructor(
    private readonly notificationsService: NotificationsService,
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
  ) {}

  private extractOptionalUserId(authHeader?: string): string | null {
    if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
      return null;
    }
    const token = authHeader.slice(7).trim();
    if (!token || token.startsWith('tudu_pat_')) {
      return null;
    }
    try {
      const payload: any = this.jwtService.verify(token);
      return payload?.sub || null;
    } catch {
      return null;
    }
  }

  private assertAdminSecret(adminSecret?: string) {
    const expected =
      this.configService.get<string>('PUSH_ADMIN_SECRET') ||
      this.configService.get<string>('JWT_SECRET');

    if (!expected || !adminSecret || adminSecret !== expected) {
      throw new UnauthorizedException('Invalid admin secret for push broadcast');
    }
  }

  @Post('register')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Register an FCM device token (Android, iOS, Web Push) and subscribe to topics',
  })
  registerDevice(
    @Body() dto: RegisterDeviceTokenDto,
    @Headers('authorization') authHeader?: string,
  ) {
    const userId = this.extractOptionalUserId(authHeader);
    return this.notificationsService.registerDevice(dto, userId);
  }

  @Post('unregister')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Unregister an FCM device token and unsubscribe from topics' })
  unregisterDevice(@Body() dto: UnregisterDeviceTokenDto) {
    return this.notificationsService.unregisterDevice(dto.token);
  }

  @Post('broadcast')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Send a broadcast push notification to a Firebase topic (requires X-Admin-Secret)',
  })
  sendBroadcast(
    @Body() dto: BroadcastNotificationDto,
    @Headers('x-admin-secret') adminSecret?: string,
  ) {
    this.assertAdminSecret(adminSecret);
    return this.notificationsService.sendBroadcast(dto);
  }

  @Get('stats')
  @ApiOperation({
    summary: 'Get registered FCM device counts by platform and locale (requires X-Admin-Secret)',
  })
  getStats(@Headers('x-admin-secret') adminSecret?: string) {
    this.assertAdminSecret(adminSecret);
    return this.notificationsService.getStats();
  }
}
