import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const WEBHOOK_EVENTS = [
  'task.created',
  'task.completed',
  'task.due_soon',
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number];

export class CreateWebhookDto {
  @ApiProperty({
    description: 'Friendly label for this webhook subscription',
    example: 'Muse Real-Time Reminders',
    maxLength: 80,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name: string;

  @ApiProperty({
    description: 'HTTPS endpoint URL that will receive signed POST events',
    example: 'https://hooks.example.com/tudu',
    maxLength: 500,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  url: string;

  @ApiPropertyOptional({
    description: 'Events to subscribe to (defaults to all supported events)',
    enum: WEBHOOK_EVENTS,
    isArray: true,
    example: ['task.created', 'task.completed', 'task.due_soon'],
  })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsIn(WEBHOOK_EVENTS, { each: true })
  events?: WebhookEventType[];
}

export class UpdateWebhookDto {
  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  url?: string;

  @ApiPropertyOptional({ enum: WEBHOOK_EVENTS, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsIn(WEBHOOK_EVENTS, { each: true })
  events?: WebhookEventType[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class DispatchDueSoonDto {
  @ApiPropertyOptional({
    description: 'Lookahead window in minutes for upcoming tasks (default: 30, min: 5, max: 180)',
    default: 30,
  })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(180)
  windowMinutes?: number;
}

export class WebhookResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ example: 'Muse Real-Time Reminders' })
  name: string;

  @ApiProperty({ example: 'https://hooks.example.com/tudu' })
  url: string;

  @ApiProperty({ example: 'whsec_a1b2c3d4••••••••' })
  secretPreview: string;

  @ApiProperty({ enum: WEBHOOK_EVENTS, isArray: true })
  events: string[];

  @ApiProperty({ example: true })
  isActive: boolean;

  @ApiPropertyOptional({ nullable: true })
  lastTriggeredAt: string | null;

  @ApiPropertyOptional({ nullable: true, example: 200 })
  lastStatusCode: number | null;

  @ApiProperty({ example: 0 })
  failureCount: number;

  @ApiProperty()
  createdAt: string;

  @ApiProperty()
  updatedAt: string;
}

export class WebhookCreatedResponseDto extends WebhookResponseDto {
  @ApiProperty({
    description: 'Full HMAC-SHA256 signing secret (shown once at creation)',
    example: 'whsec_0123456789abcdef...',
  })
  secret: string;

  @ApiProperty()
  warning: string;
}

export class WebhookListResponseDto {
  @ApiProperty({ type: [WebhookResponseDto] })
  webhooks: WebhookResponseDto[];

  @ApiProperty({ example: 2 })
  total: number;
}

export class WebhookTestResponseDto {
  @ApiProperty()
  delivered: boolean;

  @ApiPropertyOptional({ nullable: true, example: 200 })
  statusCode: number | null;

  @ApiProperty({ example: 142 })
  latencyMs: number;

  @ApiPropertyOptional({ nullable: true })
  error?: string | null;
}
