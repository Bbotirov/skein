// S22c-I MCP OAuth: PKCE (S256), authorization URL builder, token response parsing and expiry helpers.
import crypto from 'node:crypto';

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
}

export function base64Url(input: Buffer): string {
  return input.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/** RFC 7636 S256 PKCE pair: 32 random bytes -> 43-char verifier, challenge = BASE64URL(SHA256(verifier)). */
export function createPkcePair(verifier?: string): PkcePair {
  const codeVerifier = verifier ?? base64Url(crypto.randomBytes(32));
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)) {
    throw new Error('PKCE code_verifier must be 43–128 characters of [A-Za-z0-9._~-]');
  }
  const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier, 'ascii').digest());
  return { codeVerifier, codeChallenge, codeChallengeMethod: 'S256' };
}

export function createOAuthState(randomBytes: () => Buffer = () => crypto.randomBytes(16)): string {
  return randomBytes().toString('hex');
}

export function normalizeOAuthScopes(scopes: string[] | string | undefined | null): string[] {
  if (Array.isArray(scopes)) return scopes.map((s) => String(s).trim()).filter(Boolean);
  if (typeof scopes === 'string') return scopes.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
  return [];
}

export interface AuthorizationUrlInput {
  authorizationEndpoint: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scopes?: string[];
}

export function buildAuthorizationUrl(input: AuthorizationUrlInput): string {
  if (!/^https?:\/\//i.test(input.authorizationEndpoint)) {
    throw new Error('authorization_endpoint must be an http(s) URL');
  }
  const url = new URL(input.authorizationEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', input.clientId);
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('state', input.state);
  url.searchParams.set('code_challenge', input.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  const scope = normalizeOAuthScopes(input.scopes).join(' ');
  if (scope) url.searchParams.set('scope', scope);
  return url.toString();
}

export interface TokenSet {
  accessToken: string;
  tokenType: string;
  refreshToken?: string;
  expiresAt?: string | null;
  scope?: string;
}

export function parseTokenResponse(json: unknown, nowMs = Date.now()): TokenSet {
  const raw = json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
  const accessToken = typeof raw.access_token === 'string' ? raw.access_token.trim() : '';
  if (!accessToken) {
    const err = typeof raw.error === 'string' ? raw.error : 'invalid_token_response';
    const desc = typeof raw.error_description === 'string' ? `: ${raw.error_description}` : '';
    throw new Error(`OAuth token endpoint returned no access_token (${err}${desc})`);
  }
  const expiresIn = Number(raw.expires_in);
  const expiresAt = Number.isFinite(expiresIn) && expiresIn > 0 ? new Date(nowMs + expiresIn * 1000).toISOString() : null;
  return {
    accessToken,
    tokenType: typeof raw.token_type === 'string' && raw.token_type.trim() ? raw.token_type.trim() : 'Bearer',
    ...(typeof raw.refresh_token === 'string' && raw.refresh_token.trim() ? { refreshToken: raw.refresh_token.trim() } : {}),
    expiresAt,
    ...(typeof raw.scope === 'string' ? { scope: raw.scope } : {}),
  };
}

export function isOAuthTokenExpired(expiresAt: string | null | undefined, nowMs = Date.now(), skewMs = 30_000): boolean {
  if (!expiresAt) return false;
  const t = Date.parse(expiresAt);
  if (!Number.isFinite(t)) return false;
  return t - skewMs <= nowMs;
}

export function buildTokenRequestBody(input: {
  grantType: 'authorization_code' | 'refresh_token';
  clientId: string;
  code?: string;
  redirectUri?: string;
  codeVerifier?: string;
  refreshToken?: string;
  clientSecret?: string;
}): string {
  const params = new URLSearchParams();
  params.set('grant_type', input.grantType);
  params.set('client_id', input.clientId);
  if (input.grantType === 'authorization_code') {
    if (!input.code) throw new Error('Authorization code is required');
    params.set('code', input.code);
    if (input.redirectUri) params.set('redirect_uri', input.redirectUri);
    if (input.codeVerifier) params.set('code_verifier', input.codeVerifier);
  } else {
    if (!input.refreshToken) throw new Error('Refresh token is required');
    params.set('refresh_token', input.refreshToken);
  }
  if (input.clientSecret) params.set('client_secret', input.clientSecret);
  return params.toString();
}

export interface OAuthServerMetadata {
  authorizationEndpoint?: string;
  tokenEndpoint?: string;
  registrationEndpoint?: string;
  scopesSupported?: string[];
}

export function parseOAuthMetadata(json: unknown): OAuthServerMetadata {
  const raw = json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
  const str = (v: unknown) => (typeof v === 'string' && /^https?:\/\//i.test(v.trim()) ? v.trim() : undefined);
  return {
    authorizationEndpoint: str(raw.authorization_endpoint),
    tokenEndpoint: str(raw.token_endpoint),
    registrationEndpoint: str(raw.registration_endpoint),
    scopesSupported: Array.isArray(raw.scopes_supported) ? raw.scopes_supported.map(String) : undefined,
  };
}

export function oauthKeySlug(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'mcp';
}

export function parseOAuthCallback(url: string): { code?: string; state?: string; error?: string; errorDescription?: string } {
  const u = new URL(url, 'http://127.0.0.1');
  const error = u.searchParams.get('error') ?? undefined;
  return {
    ...(u.searchParams.get('code') ? { code: u.searchParams.get('code')! } : {}),
    ...(u.searchParams.get('state') ? { state: u.searchParams.get('state')! } : {}),
    ...(error ? { error } : {}),
    ...(u.searchParams.get('error_description') ? { errorDescription: u.searchParams.get('error_description')! } : {}),
  };
}
