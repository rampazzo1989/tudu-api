import { SetMetadata } from '@nestjs/common';
import { TuduScope } from './scopes.constants';

export const REQUIRED_SCOPES_KEY = 'tudu_required_scopes';

export const RequireScopes = (...scopes: TuduScope[]) =>
  SetMetadata(REQUIRED_SCOPES_KEY, scopes);
