import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch(UnauthorizedException)
export class McpUnauthorizedFilter implements ExceptionFilter {
  catch(exception: UnauthorizedException, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const proto = (request.headers['x-forwarded-proto'] as string) || request.protocol || 'https';
    const hostHeader =
      (request.headers['x-forwarded-host'] as string) ||
      request.get('host') ||
      'tudu-api-392058067245.us-central1.run.app';
    const baseUrl = `${proto}://${hostHeader}`;

    response.setHeader(
      'WWW-Authenticate',
      `Bearer realm="Tudu MCP", resource_metadata="${baseUrl}/.well-known/oauth-protected-resource", scope="tasks:read tasks:write"`,
    );

    const payload = exception.getResponse();
    response.status(exception.getStatus()).json(
      typeof payload === 'string'
        ? { statusCode: 401, error: 'Unauthorized', message: payload }
        : payload,
    );
  }
}
