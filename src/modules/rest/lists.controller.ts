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
import { ListsService } from './lists.service';
import { CreateListDto, QueryListsDto, UpdateListDto } from './dto/lists.dto';

@ApiTags('Lists')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('api/v1/lists')
@UseGuards(JwtAuthGuard, SubscriptionGuard)
export class ListsController {
  constructor(private readonly listsService: ListsService) {}

  @Get()
  @ApiOperation({ summary: 'List all user lists with task counts (optionally include tasks)' })
  listLists(@CurrentUser() user: CurrentUserData, @Query() query: QueryListsDto) {
    return this.listsService.listLists(user.id, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single list and its active tasks' })
  getList(@CurrentUser() user: CurrentUserData, @Param('id') id: string) {
    return this.listsService.getList(user.id, id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new list' })
  createList(@CurrentUser() user: CurrentUserData, @Body() dto: CreateListDto) {
    return this.listsService.createList(user.id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Partially update an existing list' })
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
  deleteList(@CurrentUser() user: CurrentUserData, @Param('id') id: string) {
    return this.listsService.deleteList(user.id, id);
  }
}
