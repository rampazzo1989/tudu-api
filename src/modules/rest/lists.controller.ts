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
import { CurrentUser, CurrentUserData } from '../../common/decorators/current-user.decorator';
import { ListsService } from './lists.service';
import { IdempotencyService } from './idempotency.service';
import { CreateListDto, QueryListsDto, UpdateListDto } from './dto/lists.dto';
import {
  DeleteResponseDto,
  ListCollectionResponseDto,
  ListResponseDto,
} from './dto/responses.dto';

@ApiTags('Lists')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('api/v1/lists')
@UseGuards(JwtAuthGuard, SubscriptionGuard)
export class ListsController {
  constructor(
    private readonly listsService: ListsService,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List all user lists with task counts (optionally include tasks)' })
  @ApiOkResponse({ type: ListCollectionResponseDto })
  listLists(@CurrentUser() user: CurrentUserData, @Query() query: QueryListsDto) {
    return this.listsService.listLists(user.id, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single list and its active tasks' })
  @ApiOkResponse({ type: ListResponseDto })
  getList(@CurrentUser() user: CurrentUserData, @Param('id') id: string) {
    return this.listsService.getList(user.id, id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new list' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Optional unique key (max 128 chars) to safely retry list creation without duplicates',
  })
  @ApiCreatedResponse({ type: ListResponseDto })
  async createList(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateListDto,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const result = await this.idempotencyService.execute({
      userId: user.id,
      key: idempotencyKey,
      method: 'POST',
      path: '/api/v1/lists',
      payload: dto,
      statusCode: HttpStatus.CREATED,
      handler: () => this.listsService.createList(user.id, dto),
    });
    if (result.replayed && res) {
      res.setHeader('X-Idempotency-Replayed', 'true');
    }
    return result.data;
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Partially update an existing list' })
  @ApiOkResponse({ type: ListResponseDto })
  updateList(
    @CurrentUser() user: CurrentUserData,
    @Param('id') id: string,
    @Body() dto: UpdateListDto,
  ) {
    return this.listsService.updateList(user.id, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Soft-delete a list and its tasks (syncs to Mobile & Web apps)' })
  @ApiOkResponse({ type: DeleteResponseDto })
  deleteList(@CurrentUser() user: CurrentUserData, @Param('id') id: string) {
    return this.listsService.deleteList(user.id, id);
  }
}
