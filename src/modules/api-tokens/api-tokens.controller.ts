import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser, CurrentUserData } from '../../common/decorators/current-user.decorator';
import { ApiTokensService } from './api-tokens.service';
import { CreateApiTokenDto } from './dto/create-api-token.dto';

@ApiTags('API Tokens')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('api/v1/api-tokens')
@UseGuards(JwtAuthGuard)
export class ApiTokensController {
  constructor(private readonly apiTokensService: ApiTokensService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new revocable personal API token (PAT)' })
  createToken(@CurrentUser() user: CurrentUserData, @Body() dto: CreateApiTokenDto) {
    return this.apiTokensService.createToken(user.id, dto, user.authMethod);
  }

  @Get()
  @ApiOperation({ summary: 'List active personal API tokens for the current user' })
  listTokens(@CurrentUser() user: CurrentUserData) {
    return this.apiTokensService.listTokens(user.id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke a personal API token immediately' })
  revokeToken(@CurrentUser() user: CurrentUserData, @Param('id') id: string) {
    return this.apiTokensService.revokeToken(user.id, id, user.authMethod);
  }
}
