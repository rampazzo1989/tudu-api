import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export interface CurrentUserData {
  id: string;
  email: string;
  name?: string | null;
  isPro?: boolean;
  authMethod?: 'jwt' | 'api_token' | 'oauth';
  apiTokenId?: string;
  oauthTokenId?: string;
  oauthClientId?: string;
  scopes?: string[];
}

export const CurrentUser = createParamDecorator(
  (data: keyof CurrentUserData | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user;
    return data ? user?.[data] : user;
  },
);
