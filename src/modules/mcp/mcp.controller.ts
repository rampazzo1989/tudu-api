import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { SubscriptionGuard } from '../../common/guards/subscription.guard';
import { CurrentUser, CurrentUserData } from '../../common/decorators/current-user.decorator';
import { McpService } from './mcp.service';
import { McpUnauthorizedFilter } from './mcp-unauthorized.filter';

@ApiTags('MCP Server')
@Controller('mcp')
@UseFilters(McpUnauthorizedFilter)
export class McpController {
  constructor(private readonly mcpService: McpService) {}

  @Get('info')
  @ApiOperation({
    summary: 'Public discovery info for the hosted Tudú MCP server (endpoint, protocol versions, tools)',
  })
  @ApiOkResponse({ description: 'Hosted MCP server metadata and available tools summary' })
  getInfo() {
    return this.mcpService.getServerInfoSummary();
  }

  @Post()
  @UseGuards(JwtAuthGuard, SubscriptionGuard)
  @Throttle({ default: { ttl: 60000, limit: 120 } })
  @ApiBearerAuth()
  @ApiSecurity('api-key')
  @ApiOperation({
    summary: 'MCP Streamable HTTP JSON-RPC 2.0 endpoint (initialize, tools/list, tools/call, resources, prompts)',
  })
  async handlePost(
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { responses, protocolVersion } = await this.mcpService.handleRpcBody(
      user.id,
      req.body,
      user.scopes,
    );

    res.setHeader('MCP-Protocol-Version', protocolVersion);
    res.setHeader('Cache-Control', 'no-store');

    if (responses === null) {
      return res.status(HttpStatus.ACCEPTED).send();
    }

    const accept = (req.headers.accept || '').toLowerCase();
    const wantsSseOnly = accept.includes('text/event-stream') && !accept.includes('application/json') && !accept.includes('*/*');

    if (wantsSseOnly) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.status(HttpStatus.OK);
      res.write(`event: message\ndata: ${JSON.stringify(responses)}\n\n`);
      return res.end();
    }

    return res.status(HttpStatus.OK).json(responses);
  }

  @Get()
  @UseGuards(JwtAuthGuard, SubscriptionGuard)
  @ApiBearerAuth()
  @ApiSecurity('api-key')
  @ApiOperation({
    summary: 'MCP Streamable HTTP GET (returns 405 in stateless mode; use POST /mcp)',
  })
  handleGet(@Res() res: Response) {
    res.setHeader('Allow', 'POST, DELETE');
    return res.status(HttpStatus.METHOD_NOT_ALLOWED).json({
      error: 'Method Not Allowed',
      message: 'This stateless MCP server handles Streamable HTTP requests via POST /mcp.',
    });
  }

  @Delete()
  @UseGuards(JwtAuthGuard, SubscriptionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiSecurity('api-key')
  @ApiOperation({
    summary: 'MCP Streamable HTTP session termination (no-op 204 in stateless mode)',
  })
  handleDelete() {
    return;
  }
}
