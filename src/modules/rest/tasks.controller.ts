import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { SubscriptionGuard } from '../../common/guards/subscription.guard';
import { CurrentUser, CurrentUserData } from '../../common/decorators/current-user.decorator';
import { TasksService } from './tasks.service';
import {
  CompleteTaskDto,
  CreateNaturalTaskDto,
  CreateTaskDto,
  QueryTasksDto,
  UpdateTaskDto,
} from './dto/tasks.dto';

@ApiTags('Tasks')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('api/v1/tasks')
@UseGuards(JwtAuthGuard, SubscriptionGuard)
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Get()
  @ApiOperation({ summary: 'List tasks with optional filters (list, done, starred, due, search)' })
  listTasks(@CurrentUser() user: CurrentUserData, @Query() query: QueryTasksDto) {
    return this.tasksService.listTasks(user.id, query);
  }

  @Post('natural')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create a task from natural language using AI (auto-assigns emoji, list, date, time, recurrence)',
  })
  createNaturalTask(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateNaturalTaskDto,
  ) {
    return this.tasksService.createNaturalTask(user.id, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single task by ID' })
  getTask(@CurrentUser() user: CurrentUserData, @Param('id') id: string) {
    return this.tasksService.getTask(user.id, id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new task (accepts listId or listName)' })
  createTask(@CurrentUser() user: CurrentUserData, @Body() dto: CreateTaskDto) {
    return this.tasksService.createTask(user.id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Partially update an existing task' })
  updateTask(
    @CurrentUser() user: CurrentUserData,
    @Param('id') id: string,
    @Body() dto: UpdateTaskDto,
  ) {
    return this.tasksService.updateTask(user.id, id, dto);
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark a task as completed (or pass { done: false } to reopen)' })
  completeTask(
    @CurrentUser() user: CurrentUserData,
    @Param('id') id: string,
    @Body() dto: CompleteTaskDto,
  ) {
    return this.tasksService.completeTask(user.id, id, dto?.done ?? true);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Soft-delete a task (syncs deletion to Mobile & Web apps)' })
  deleteTask(@CurrentUser() user: CurrentUserData, @Param('id') id: string) {
    return this.tasksService.deleteTask(user.id, id);
  }
}
