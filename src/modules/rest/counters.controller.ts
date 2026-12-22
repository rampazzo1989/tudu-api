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
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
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
import { CountersService } from './counters.service';
import { CreateCounterDto, IncrementCounterDto, UpdateCounterDto } from './dto/counters.dto';
import {
  CounterListResponseDto,
  CounterResponseDto,
  DeleteResponseDto,
} from './dto/responses.dto';

@ApiTags('Counters')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('api/v1/counters')
@UseGuards(JwtAuthGuard, SubscriptionGuard, ScopesGuard)
export class CountersController {
  constructor(private readonly countersService: CountersService) {}

  @Get()
  @RequireScopes('tasks:read')
  @ApiOperation({ summary: 'List all active counters' })
  @ApiOkResponse({ type: CounterListResponseDto })
  listCounters(@CurrentUser() user: CurrentUserData) {
    return this.countersService.listCounters(user.id);
  }

  @Get(':id')
  @RequireScopes('tasks:read')
  @ApiOperation({ summary: 'Get a single counter by ID' })
  @ApiOkResponse({ type: CounterResponseDto })
  getCounter(@CurrentUser() user: CurrentUserData, @Param('id') id: string) {
    return this.countersService.getCounter(user.id, id);
  }

  @Post()
  @RequireScopes('tasks:write')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new counter' })
  @ApiCreatedResponse({ type: CounterResponseDto })
  createCounter(@CurrentUser() user: CurrentUserData, @Body() dto: CreateCounterDto) {
    return this.countersService.createCounter(user.id, dto);
  }

  @Patch(':id')
  @RequireScopes('tasks:write')
  @ApiOperation({ summary: 'Partially update an existing counter' })
  @ApiOkResponse({ type: CounterResponseDto })
  updateCounter(
    @CurrentUser() user: CurrentUserData,
    @Param('id') id: string,
    @Body() dto: UpdateCounterDto,
  ) {
    return this.countersService.updateCounter(user.id, id, dto);
  }

  @Post(':id/increment')
  @RequireScopes('tasks:write')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Increment or decrement a counter (defaults to +step)' })
  @ApiOkResponse({ type: CounterResponseDto })
  incrementCounter(
    @CurrentUser() user: CurrentUserData,
    @Param('id') id: string,
    @Body() dto: IncrementCounterDto,
  ) {
    return this.countersService.incrementCounter(user.id, id, dto);
  }

  @Delete(':id')
  @RequireScopes('tasks:write')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Soft-delete a counter (syncs to Mobile & Web apps)' })
  @ApiOkResponse({ type: DeleteResponseDto })
  deleteCounter(@CurrentUser() user: CurrentUserData, @Param('id') id: string) {
    return this.countersService.deleteCounter(user.id, id);
  }
}
