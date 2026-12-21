import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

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
}
