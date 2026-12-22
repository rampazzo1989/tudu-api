import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const RECURRENCE_VALUES = ['daily', 'weekly', 'monthly', 'yearly'] as const;

export class QueryTasksDto {
  @ApiPropertyOptional({ description: 'Filter by list ID' })
  @IsOptional()
  @IsString()
  listId?: string;

  @ApiPropertyOptional({ description: 'Filter by list name (case-insensitive substring match)' })
  @IsOptional()
  @IsString()
  listName?: string;

  @ApiPropertyOptional({ enum: ['true', 'false'], description: 'Filter by completion state' })
  @IsOptional()
  @IsIn(['true', 'false'])
  done?: 'true' | 'false';

  @ApiPropertyOptional({ enum: ['true', 'false'], description: 'Filter by starred state' })
  @IsOptional()
  @IsIn(['true', 'false'])
  starred?: 'true' | 'false';

  @ApiPropertyOptional({ enum: ['true', 'false'], description: 'Filter tasks without a list' })
  @IsOptional()
  @IsIn(['true', 'false'])
  unlisted?: 'true' | 'false';

  @ApiPropertyOptional({
    enum: ['true', 'false'],
    description: 'Include archived tasks (default: false)',
  })
  @IsOptional()
  @IsIn(['true', 'false'])
  archived?: 'true' | 'false';

  @ApiPropertyOptional({
    enum: ['today', 'overdue', 'upcoming', 'none'],
    description: 'Filter by due date bucket',
  })
  @IsOptional()
  @IsIn(['today', 'overdue', 'upcoming', 'none'])
  due?: 'today' | 'overdue' | 'upcoming' | 'none';

  @ApiPropertyOptional({ description: 'Filter tasks due on or after ISO timestamp' })
  @IsOptional()
  @IsISO8601()
  dueFrom?: string;

  @ApiPropertyOptional({ description: 'Filter tasks due on or before ISO timestamp' })
  @IsOptional()
  @IsISO8601()
  dueTo?: string;

  @ApiPropertyOptional({ description: 'Case-insensitive search across title and description' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({
    description: 'IANA timezone used for "today" / "overdue" filters (default: America/Sao_Paulo)',
    example: 'America/Sao_Paulo',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional({ description: 'Maximum tasks to return (default 100, max 500)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}

export class CreateTaskDto {
  @ApiProperty({ description: 'Task title (optionally prefixed with an emoji)', example: '🛒 Comprar café' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  title: string;

  @ApiPropertyOptional({ description: 'Optional detailed notes or description' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ description: 'Target list ID. Omit to create an unlisted task.' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  listId?: string | null;

  @ApiPropertyOptional({
    description: 'Target list name (case-insensitive). Resolved automatically if listId is omitted.',
    example: 'Compras',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  listName?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  done?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  starred?: boolean;

  @ApiPropertyOptional({
    description: 'Due date/time in ISO-8601 format (e.g. "2026-12-22T09:00:00-03:00" or "2026-12-22")',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsISO8601()
  dueDate?: string | null;

  @ApiPropertyOptional({ description: 'Whether dueDate includes a specific time', default: false })
  @IsOptional()
  @IsBoolean()
  hasTime?: boolean;

  @ApiPropertyOptional({ enum: RECURRENCE_VALUES })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn(RECURRENCE_VALUES)
  recurrence?: 'daily' | 'weekly' | 'monthly' | 'yearly' | null;

  @ApiPropertyOptional({ description: 'Optional section ID inside the target list' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  sectionId?: string | null;

  @ApiPropertyOptional({ description: 'Sort order' })
  @IsOptional()
  @IsInt()
  order?: number;
}

export class CreateNaturalTaskDto {
  @ApiProperty({
    description: 'Natural language instruction to parse and create as a task using AI',
    example: 'Me lembra de pagar a conta de luz amanhã às 9h na lista Casa',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  text: string;

  @ApiPropertyOptional({ example: 'America/Sao_Paulo' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional({ example: 'pt-BR' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  locale?: string;

  @ApiPropertyOptional({ description: 'Optional reference ISO timestamp (defaults to server now)' })
  @IsOptional()
  @IsISO8601()
  now?: string;
}

export class UpdateTaskDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  listId?: string | null;

  @ApiPropertyOptional({ description: 'Move task to a list resolved by name (case-insensitive)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  listName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  done?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  starred?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsISO8601()
  dueDate?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  hasTime?: boolean;

  @ApiPropertyOptional({ enum: RECURRENCE_VALUES })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn(RECURRENCE_VALUES)
  recurrence?: 'daily' | 'weekly' | 'monthly' | 'yearly' | null;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  sectionId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  order?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isArchived?: boolean;
}

export class CompleteTaskDto {
  @ApiPropertyOptional({ description: 'Set completion status (defaults to true)', default: true })
  @IsOptional()
  @IsBoolean()
  done?: boolean;
}

export class QueryAgendaDto {
  @ApiPropertyOptional({
    enum: ['today', 'week'],
    default: 'today',
    description: 'Agenda window: "today" or next 7 days ("week")',
  })
  @IsOptional()
  @IsIn(['today', 'week'])
  range?: 'today' | 'week';

  @ApiPropertyOptional({
    example: 'America/Sao_Paulo',
    default: 'America/Sao_Paulo',
    description: 'IANA timezone used to compute day/week boundaries',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional({
    enum: ['true', 'false'],
    default: 'true',
    description: 'Include pending overdue tasks before windowStart',
  })
  @IsOptional()
  @IsIn(['true', 'false'])
  includeOverdue?: 'true' | 'false';

  @ApiPropertyOptional({
    enum: ['true', 'false'],
    default: 'false',
    description: 'Include completed tasks inside the scheduled window',
  })
  @IsOptional()
  @IsIn(['true', 'false'])
  includeDone?: 'true' | 'false';
}

export class BatchCreateTasksDto {
  @ApiProperty({
    type: [CreateTaskDto],
    description: 'Array of tasks to create in batch (1 to 50 items)',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CreateTaskDto)
  tasks: CreateTaskDto[];
}
