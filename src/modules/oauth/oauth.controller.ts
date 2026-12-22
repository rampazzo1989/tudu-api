import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser, CurrentUserData } from '../../common/decorators/current-user.decorator';
import { OAuthService } from './oauth.service';
import { OAuthAuthorizeDecisionDto } from './dto/oauth.dto';

@ApiTags('OAuth 2.0 (MCP Auth)')
@Controller()
export class OAuthController {
  constructor(private readonly oauthService: OAuthService) {}

  private resolveBaseUrl(req: Request): string {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host =
      (req.headers['x-forwarded-host'] as string) ||
      req.get('host') ||
      'tudu-api-392058067245.us-central1.run.app';
    return `${proto}://${host}`;
  }

  @Get('.well-known/oauth-protected-resource')
  @ApiOperation({ summary: 'RFC 9728 OAuth Protected Resource Metadata for MCP discovery' })
  getProtectedResourceMetadata(@Req() req: Request) {
    return this.oauthService.getProtectedResourceMetadata(this.resolveBaseUrl(req));
  }

  @Get('.well-known/oauth-protected-resource/mcp')
  @ApiOperation({ summary: 'RFC 9728 OAuth Protected Resource Metadata for /mcp' })
  getProtectedResourceMetadataMcp(@Req() req: Request) {
    return this.oauthService.getProtectedResourceMetadata(this.resolveBaseUrl(req));
  }

  @Get('.well-known/oauth-authorization-server')
  @ApiOperation({ summary: 'RFC 8414 OAuth 2.0 Authorization Server Metadata' })
  getAuthorizationServerMetadata(@Req() req: Request) {
    return this.oauthService.getAuthorizationServerMetadata(this.resolveBaseUrl(req));
  }

  @Post('oauth/register')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @ApiOperation({ summary: 'RFC 7591 Dynamic Client Registration for MCP clients' })
  registerClient(@Req() req: Request) {
    return this.oauthService.registerClient(req.body);
  }

  @Get('oauth/authorize')
  @ApiOperation({
    summary: 'OAuth 2.0 Authorization Endpoint (validates params and redirects to Tudú Web consent screen)',
  })
  async authorize(
    @Query() query: Record<string, string | undefined>,
    @Res() res: Response,
  ) {
    await this.oauthService.validateAuthorizeRequest({
      clientId: query.client_id,
      redirectUri: query.redirect_uri,
      responseType: query.response_type,
      scope: query.scope,
      state: query.state,
      codeChallenge: query.code_challenge,
      codeChallengeMethod: query.code_challenge_method,
      resource: query.resource,
    });

    const consentUrl = this.oauthService.buildConsentPageUrl(query);
    return res.redirect(HttpStatus.FOUND, consentUrl);
  }

  @Get('oauth/authorize/details')
  @ApiOperation({ summary: 'Fetch validated OAuth client & requested scopes for the consent screen' })
  getAuthorizeDetails(@Query() query: Record<string, string | undefined>) {
    return this.oauthService.validateAuthorizeRequest({
      clientId: query.client_id,
      redirectUri: query.redirect_uri,
      responseType: query.response_type,
      scope: query.scope,
      state: query.state,
      codeChallenge: query.code_challenge,
      codeChallengeMethod: query.code_challenge_method,
      resource: query.resource,
    });
  }

  @Post('oauth/authorize/decision')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Approve or deny an OAuth authorization request (requires user JWT)' })
  decideAuthorization(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: OAuthAuthorizeDecisionDto,
  ) {
    return this.oauthService.processAuthorizeDecision(user.id, dto, user.authMethod);
  }

  @Post('oauth/token')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  @ApiOperation({ summary: 'OAuth 2.0 Token Endpoint (authorization_code with PKCE S256 & refresh_token)' })
  async exchangeToken(
    @Req() req: Request,
    @Headers('authorization') authHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    return this.oauthService.exchangeToken(req.body, authHeader);
  }

  @Post('oauth/revoke')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'RFC 7009 OAuth 2.0 Token Revocation Endpoint' })
  revokeToken(@Req() req: Request) {
    return this.oauthService.revokeToken(req.body?.token);
  }

  @Get('api/v1/oauth/connections')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List active OAuth applications connected to the authenticated user' })
  listConnections(@CurrentUser() user: CurrentUserData) {
    return this.oauthService.listUserConnections(user.id);
  }

  @Delete('api/v1/oauth/connections/:id')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoke a connected OAuth application immediately' })
  revokeConnection(
    @CurrentUser() user: CurrentUserData,
    @Param('id') id: string,
  ) {
    return this.oauthService.revokeUserConnection(user.id, id, user.authMethod);
  }
}
