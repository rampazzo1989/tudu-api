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
import { ApiBearerAuth, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { SubscriptionGuard } from '../../common/guards/subscription.guard';
import { CurrentUser, CurrentUserData } from '../../common/decorators/current-user.decorator';
import { CountersService } from './counters.service';
import { CreateCounterDto, IncrementCounterDto, UpdateCounterDto } from './dto/counters.dto';

@ApiTags('Counters')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('api/v1/counters')
@UseGuards(JwtAuthGuard, SubscriptionGuard)
export class CountersController {
  constructor(private readonly countersService: CountersService) {}

  @Get()
  @ApiOperation({ summary: 'List all active counters' })
  listCounters(@CurrentUser() user: CurrentUserData) {
    return this.countersService.listCounters(user.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single counter by ID' })
  getCounter(@CurrentUser() user: CurrentUserData, @Param('id') id: string) {
    return this.countersService.getCounter(user.id, id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new counter' })
  createCounter(@CurrentUser() user: CurrentUserData, @Body() dto: CreateCounterDto) {
    return this.countersService.createCounter(user.id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Partially update an existing counter' })
  updateCounter(
    @CurrentUser() user: CurrentUserData,
    @Param('id') id: string,
    @Body() dto: UpdateCounterDto,
  ) {
    return this.countersService.updateCounter(user.id, id, dto);
  }

  @Post(':id/increment')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Increment or decrement a counter (defaults to +step)' })
  incrementCounter(
    @CurrentUser() user: CurrentUserData,
    @Param('id') id: string,
    @Body() dto: IncrementCounterDto,
  ) {
    return this.countersService.incrementCounter(user.id, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Soft-delete a counter (syncs to Mobile & Web apps)' })
  deleteCounter(@CurrentUser() user: CurrentUserData, @Param('id') id: string) {
    return this.countersService.deleteCounter(user.id, id);
  }
}
