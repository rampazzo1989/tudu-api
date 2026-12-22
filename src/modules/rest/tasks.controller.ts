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
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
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
import { TasksService } from './tasks.service';
import { IdempotencyService } from './idempotency.service';
import {
  BatchCreateTasksDto,
  CompleteTaskDto,
  CreateNaturalTaskDto,
  CreateTaskDto,
  QueryAgendaDto,
  QueryTasksDto,
  UpdateTaskDto,
} from './dto/tasks.dto';
import {
  AgendaResponseDto,
  BatchCreateTasksResponseDto,
  DeleteResponseDto,
  NaturalTaskResponseDto,
  TaskListResponseDto,
  TaskResponseDto,
} from './dto/responses.dto';

@ApiTags('Tasks')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('api/v1/tasks')
@UseGuards(JwtAuthGuard, SubscriptionGuard, ScopesGuard)
export class TasksController {
  constructor(
    private readonly tasksService: TasksService,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  @Get()
  @RequireScopes('tasks:read')
  @ApiOperation({ summary: 'List tasks with optional filters (list, done, starred, due, search)' })
  @ApiOkResponse({ type: TaskListResponseDto })
  listTasks(@CurrentUser() user: CurrentUserData, @Query() query: QueryTasksDto) {
    return this.tasksService.listTasks(user.id, query);
  }

  @Get('agenda')
  @RequireScopes('tasks:read')
  @ApiOperation({
    summary: 'Get timezone-aware agenda for today or the next 7 days (overdue + scheduled)',
  })
  @ApiOkResponse({ type: AgendaResponseDto })
  getAgenda(@CurrentUser() user: CurrentUserData, @Query() query: QueryAgendaDto) {
    return this.tasksService.getAgenda(user.id, query);
  }

  @Post('batch')
  @RequireScopes('tasks:write')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create up to 50 tasks in a single atomic batch' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Optional unique key (max 128 chars) to safely retry creation without duplicates',
  })
  @ApiCreatedResponse({ type: BatchCreateTasksResponseDto })
  async createTasksBatch(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: BatchCreateTasksDto,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const result = await this.idempotencyService.execute({
      userId: user.id,
      key: idempotencyKey,
      method: 'POST',
      path: '/api/v1/tasks/batch',
      payload: dto,
      statusCode: HttpStatus.CREATED,
      handler: () => this.tasksService.createTasksBatch(user.id, dto),
    });
    if (result.replayed && res) {
      res.setHeader('X-Idempotency-Replayed', 'true');
    }
    return result.data;
  }

  @Post('natural')
  @RequireScopes('tasks:write')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create a task from natural language using AI (auto-assigns emoji, list, date, time, recurrence)',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Optional unique key to safely retry natural-language task creation without duplicates',
  })
  @ApiCreatedResponse({ type: NaturalTaskResponseDto })
  async createNaturalTask(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateNaturalTaskDto,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const result = await this.idempotencyService.execute({
      userId: user.id,
      key: idempotencyKey,
      method: 'POST',
      path: '/api/v1/tasks/natural',
      payload: dto,
      statusCode: HttpStatus.CREATED,
      handler: () => this.tasksService.createNaturalTask(user.id, dto),
    });
    if (result.replayed && res) {
      res.setHeader('X-Idempotency-Replayed', 'true');
    }
    return result.data;
  }

  @Get(':id')
  @RequireScopes('tasks:read')
  @ApiOperation({ summary: 'Get a single task by ID' })
  @ApiOkResponse({ type: TaskResponseDto })
  getTask(@CurrentUser() user: CurrentUserData, @Param('id') id: string) {
    return this.tasksService.getTask(user.id, id);
  }

  @Post()
  @RequireScopes('tasks:write')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new task (accepts listId or listName)' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Optional unique key (max 128 chars) to safely retry task creation without duplicates',
  })
  @ApiCreatedResponse({ type: TaskResponseDto })
  async createTask(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateTaskDto,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const result = await this.idempotencyService.execute({
      userId: user.id,
      key: idempotencyKey,
      method: 'POST',
      path: '/api/v1/tasks',
      payload: dto,
      statusCode: HttpStatus.CREATED,
      handler: () => this.tasksService.createTask(user.id, dto),
    });
    if (result.replayed && res) {
      res.setHeader('X-Idempotency-Replayed', 'true');
    }
    return result.data;
  }

  @Patch(':id')
  @RequireScopes('tasks:write')
  @ApiOperation({ summary: 'Partially update an existing task' })
  @ApiOkResponse({ type: TaskResponseDto })
  updateTask(
    @CurrentUser() user: CurrentUserData,
    @Param('id') id: string,
    @Body() dto: UpdateTaskDto,
  ) {
    return this.tasksService.updateTask(user.id, id, dto);
  }

  @Post(':id/complete')
  @RequireScopes('tasks:write')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark a task as completed (or pass { done: false } to reopen)' })
  @ApiOkResponse({ type: TaskResponseDto })
  completeTask(
    @CurrentUser() user: CurrentUserData,
    @Param('id') id: string,
    @Body() dto: CompleteTaskDto,
  ) {
    return this.tasksService.completeTask(user.id, id, dto?.done ?? true);
  }

  @Delete(':id')
  @RequireScopes('tasks:write')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Soft-delete a task (syncs deletion to Mobile & Web apps)' })
  @ApiOkResponse({ type: DeleteResponseDto })
  deleteTask(@CurrentUser() user: CurrentUserData, @Param('id') id: string) {
    return this.tasksService.deleteTask(user.id, id);
  }
}
