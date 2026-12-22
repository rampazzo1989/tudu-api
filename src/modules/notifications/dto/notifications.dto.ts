import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
} from 'class-validator';

export class RegisterDeviceTokenDto {
  @ApiProperty({ description: 'FCM registration token for Android, iOS, or Web Push' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  token: string;

  @ApiProperty({ enum: ['android', 'ios', 'web'], example: 'web' })
  @IsString()
  @IsIn(['android', 'ios', 'web'])
  platform: 'android' | 'ios' | 'web';

  @ApiPropertyOptional({
    description: 'User language code (pt, en, es, it)',
    example: 'pt-BR',
  })
  @IsOptional()
  @IsString()
  @MaxLength(16)
  locale?: string;
}

export class UnregisterDeviceTokenDto {
  @ApiProperty({ description: 'FCM registration token to unregister' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  token: string;
}

export class BroadcastNotificationDto {
  @ApiProperty({ example: '🎄 Feliz Natal!' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title: string;

  @ApiProperty({
    example: 'A equipe do Tudú deseja um Natal incrível e um Ano Novo super organizado!',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  body: string;

  @ApiPropertyOptional({
    description:
      'Target FCM topic (e.g. all_users, lang_pt, lang_en, lang_es, lang_it, platform_web, platform_android, platform_ios)',
    default: 'all_users',
    example: 'all_users',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  topic?: string;

  @ApiPropertyOptional({ description: 'Optional image URL to display in the notification' })
  @IsOptional()
  @IsUrl()
  imageUrl?: string;

  @ApiPropertyOptional({
    description: 'Optional URL to open when clicked on Web Push',
    example: 'https://tudu-web.web.app',
  })
  @IsOptional()
  @IsUrl()
  clickActionUrl?: string;

  @ApiPropertyOptional({ description: 'Optional string key/value metadata payload' })
  @IsOptional()
  @IsObject()
  data?: Record<string, string>;
}
