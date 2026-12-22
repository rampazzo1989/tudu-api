import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class TaskResponseDto {
  @ApiProperty({ example: '7b532f1e-1d8a-4e2f-8a3b-1a2b3c4d5e6f' })
  id: string;

  @ApiProperty({ example: '🛒 Comprar café' })
  title: string;

  @ApiProperty({ example: '🛒 Comprar café', description: 'Alias for title (mobile/web parity)' })
  label: string;

  @ApiPropertyOptional({ nullable: true, example: 'Torra média em grãos' })
  description: string | null;

  @ApiProperty({ example: false })
  done: boolean;

  @ApiProperty({ example: false })
  starred: boolean;

  @ApiPropertyOptional({ nullable: true, example: 'c4567890-1234-4abc-9def-0123456789ab' })
  listId: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Compras' })
  listName: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '2026-12-22T12:00:00.000Z',
    description: 'Explicit ISO-8601 UTC timestamp (or null when unscheduled)',
  })
  dueDate: string | null;

  @ApiProperty({ example: false })
  hasTime: boolean;

  @ApiPropertyOptional({
    nullable: true,
    enum: ['daily', 'weekly', 'monthly', 'yearly'],
    example: null,
  })
  recurrence: string | null;

  @ApiPropertyOptional({ nullable: true, example: null })
  sectionId: string | null;

  @ApiProperty({ example: 0 })
  order: number;

  @ApiProperty({ example: false })
  isArchived: boolean;

  @ApiProperty({ example: false })
  isUnlisted: boolean;

  @ApiProperty({ example: '2026-12-22T14:00:00.000Z' })
  createdAt: string;

  @ApiProperty({ example: '2026-12-22T14:00:00.000Z' })
  updatedAt: string;
}

export class TaskListResponseDto {
  @ApiProperty({ type: [TaskResponseDto] })
  tasks: TaskResponseDto[];

  @ApiProperty({ example: 12 })
  total: number;
}

export class AgendaCountsDto {
  @ApiProperty({ example: 2 })
  overdue: number;

  @ApiProperty({ example: 5 })
  scheduled: number;

  @ApiProperty({ example: 7 })
  total: number;
}

export class AgendaResponseDto {
  @ApiProperty({ enum: ['today', 'week'], example: 'today' })
  range: 'today' | 'week';

  @ApiProperty({ example: 'America/Sao_Paulo' })
  timezone: string;

  @ApiProperty({ example: '2026-12-22T03:00:00.000Z' })
  windowStart: string;

  @ApiProperty({ example: '2026-12-23T02:59:59.999Z' })
  windowEnd: string;

  @ApiProperty({ type: [TaskResponseDto] })
  overdue: TaskResponseDto[];

  @ApiProperty({ type: [TaskResponseDto] })
  scheduled: TaskResponseDto[];

  @ApiProperty({ type: AgendaCountsDto })
  counts: AgendaCountsDto;
}

export class BatchCreateTasksResponseDto {
  @ApiProperty({ type: [TaskResponseDto] })
  tasks: TaskResponseDto[];

  @ApiProperty({ example: 3 })
  createdCount: number;
}

export class NaturalTaskResponseDto {
  @ApiProperty({ example: true })
  created: boolean;

  @ApiPropertyOptional({ type: TaskResponseDto, nullable: true })
  task: TaskResponseDto | null;

  @ApiProperty({ type: 'object', additionalProperties: true })
  parsed: Record<string, any>;

  @ApiProperty({ example: 'deepseek' })
  providerUsed: string;
}

export class DeleteResponseDto {
  @ApiProperty({ example: true })
  deleted: boolean;

  @ApiProperty({ example: '7b532f1e-1d8a-4e2f-8a3b-1a2b3c4d5e6f' })
  id: string;

  @ApiProperty({ example: '2026-12-22T14:05:00.000Z' })
  deletedAt: string;
}

export class ListSummaryTaskDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  title: string;

  @ApiProperty()
  label: string;

  @ApiPropertyOptional({ nullable: true })
  description: string | null;

  @ApiProperty()
  done: boolean;

  @ApiProperty()
  starred: boolean;

  @ApiPropertyOptional({ nullable: true })
  dueDate: string | null;

  @ApiProperty()
  hasTime: boolean;

  @ApiPropertyOptional({ nullable: true })
  recurrence: string | null;

  @ApiPropertyOptional({ nullable: true })
  sectionId: string | null;

  @ApiProperty()
  order: number;

  @ApiProperty()
  createdAt: string;

  @ApiProperty()
  updatedAt: string;
}

export class ListResponseDto {
  @ApiProperty({ example: 'c4567890-1234-4abc-9def-0123456789ab' })
  id: string;

  @ApiProperty({ example: 'Compras' })
  name: string;

  @ApiProperty({ example: 'Compras' })
  label: string;

  @ApiPropertyOptional({ nullable: true, example: '#4F46E5' })
  color: string | null;

  @ApiPropertyOptional({ nullable: true, example: '🛒' })
  icon: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Casa' })
  groupName: string | null;

  @ApiPropertyOptional({ nullable: true, type: 'array', items: { type: 'object' } })
  sections: any;

  @ApiPropertyOptional({ nullable: true })
  orderingPrompt: string | null;

  @ApiProperty({ example: 0 })
  order: number;

  @ApiProperty({ example: false })
  isArchived: boolean;

  @ApiProperty({ example: 4 })
  pendingTasksCount: number;

  @ApiProperty({ example: 10 })
  totalTasksCount: number;

  @ApiPropertyOptional({ type: [ListSummaryTaskDto] })
  tasks?: ListSummaryTaskDto[];

  @ApiProperty()
  createdAt: string;

  @ApiProperty()
  updatedAt: string;
}

export class ListCollectionResponseDto {
  @ApiProperty({ type: [ListResponseDto] })
  lists: ListResponseDto[];

  @ApiProperty({ example: 5 })
  total: number;
}

export class CounterResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ example: 'Copos de água' })
  name: string;

  @ApiProperty({ example: 6 })
  count: number;

  @ApiProperty({ example: 1 })
  step: number;

  @ApiPropertyOptional({ nullable: true })
  color: string | null;

  @ApiPropertyOptional({ nullable: true })
  icon: string | null;

  @ApiProperty({ example: 0 })
  order: number;

  @ApiProperty()
  createdAt: string;

  @ApiProperty()
  updatedAt: string;
}

export class CounterListResponseDto {
  @ApiProperty({ type: [CounterResponseDto] })
  counters: CounterResponseDto[];

  @ApiProperty({ example: 3 })
  total: number;
}
