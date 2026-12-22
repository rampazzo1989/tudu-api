import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class OAuthAuthorizeDecisionDto {
  @ApiProperty({ description: 'Whether the user approved the authorization request' })
  @IsBoolean()
  approve: boolean;

  @ApiProperty({ description: 'OAuth client_id' })
  @IsString()
  @IsNotEmpty()
  clientId: string;

  @ApiProperty({ description: 'Validated redirect_uri' })
  @IsString()
  @IsNotEmpty()
  redirectUri: string;

  @ApiPropertyOptional({
    description: 'Approved scopes (subset of requested scopes)',
    example: ['tasks:read', 'tasks:write'],
    isArray: true,
    enum: ['tasks:read', 'tasks:write'],
  })
  @IsOptional()
  @IsArray()
  @IsIn(['tasks:read', 'tasks:write'], { each: true })
  scopes?: Array<'tasks:read' | 'tasks:write'>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(512)
  state?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(256)
  codeChallenge?: string;

  @ApiPropertyOptional({ enum: ['S256'] })
  @IsOptional()
  @IsIn(['S256'])
  codeChallengeMethod?: 'S256';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(512)
  resource?: string;
}
