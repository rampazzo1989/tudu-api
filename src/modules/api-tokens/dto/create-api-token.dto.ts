import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const ALLOWED_TOKEN_SCOPES = ['tasks:read', 'tasks:write', '*'] as const;

export class CreateApiTokenDto {
  @ApiProperty({
    description: 'Friendly name for the API token (e.g. "Muse (Meta AI)", "n8n Automation")',
    example: 'Muse (Meta AI)',
    maxLength: 80,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name: string;

  @ApiPropertyOptional({
    description: 'Optional expiration in days (1 to 3650). Omit or pass null for a non-expiring token.',
    example: null,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  expiresInDays?: number | null;

  @ApiPropertyOptional({
    description:
      'Optional scopes for this token. Defaults to ["tasks:read", "tasks:write"]. Pass ["tasks:read"] for read-only tokens.',
    example: ['tasks:read', 'tasks:write'],
    isArray: true,
    enum: ALLOWED_TOKEN_SCOPES,
  })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsIn(ALLOWED_TOKEN_SCOPES, { each: true })
  scopes?: Array<'tasks:read' | 'tasks:write' | '*'>;
}
