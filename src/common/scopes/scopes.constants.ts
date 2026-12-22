export const SUPPORTED_SCOPES = ['tasks:read', 'tasks:write'] as const;
export type TuduScope = (typeof SUPPORTED_SCOPES)[number];

export function hasRequiredScopes(
  grantedScopes: string[] | undefined,
  requiredScopes: string[],
): boolean {
  if (!requiredScopes || requiredScopes.length === 0) {
    return true;
  }

  // Legacy JWT sessions or wildcard tokens have full access
  if (!grantedScopes || grantedScopes.length === 0 || grantedScopes.includes('*')) {
    return true;
  }

  return requiredScopes.every(req => grantedScopes.includes(req));
}

export function normalizeScopesInput(raw?: string | string[] | null): TuduScope[] {
  const parts = Array.isArray(raw)
    ? raw.flatMap(s => String(s).split(/\s+/))
    : typeof raw === 'string'
      ? raw.split(/\s+/)
      : [];

  const cleaned = parts.map(s => s.trim()).filter(Boolean);
  if (cleaned.length === 0 || cleaned.includes('*')) {
    return ['tasks:read', 'tasks:write'];
  }

  const valid = Array.from(
    new Set(
      cleaned.filter((s): s is TuduScope =>
        (SUPPORTED_SCOPES as readonly string[]).includes(s),
      ),
    ),
  );

  return valid.length > 0 ? valid : ['tasks:read', 'tasks:write'];
}
