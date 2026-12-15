import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  base64Url,
  buildAuthorizationUrl,
  buildTokenRequestBody,
  createOAuthState,
  createPkcePair,
  isOAuthTokenExpired,
  normalizeOAuthScopes,
  oauthKeySlug,
  parseOAuthCallback,
  parseOAuthMetadata,
  parseTokenResponse,
} from '../mcpOAuth';
import { McpOAuthHost } from '../../qoderBridge/mcpOAuthHost';

describe('S22c-I MCP OAuth: PKCE, URL building, token parsing', () => {
  it('creates the RFC 7636 S256 challenge from the verifier', () => {
    const pkce = createPkcePair('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    expect(pkce).toEqual({
      codeVerifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
      codeChallenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      codeChallengeMethod: 'S256',
    });
    const random = createPkcePair();
    expect(random.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(random.codeChallenge).toBe(base64Url(crypto.createHash('sha256').update(random.codeVerifier, 'ascii').digest()));
    expect(() => createPkcePair('short')).toThrow(/43–128/);
    expect(createOAuthState(() => Buffer.from([1, 2, 3, 4]))).toBe('01020304');
  });

  it('builds the authorization URL with S256, state, redirect and scopes', () => {
    const url = new URL(
      buildAuthorizationUrl({
        authorizationEndpoint: 'https://auth.example/authorize?tenant=t1',
        clientId: 'client-1',
        redirectUri: 'http://127.0.0.1:43123/callback',
        state: 'abc',
        codeChallenge: 'challenge',
        scopes: ['mcp.read', ' mcp.write '],
      }),
    );
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('client_id')).toBe('client-1');
    expect(url.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:43123/callback');
    expect(url.searchParams.get('state')).toBe('abc');
    expect(url.searchParams.get('code_challenge')).toBe('challenge');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('scope')).toBe('mcp.read mcp.write');
    expect(url.searchParams.get('tenant')).toBe('t1');
    expect(() =>
      buildAuthorizationUrl({ authorizationEndpoint: 'file:///x', clientId: 'c', redirectUri: 'r', state: 's', codeChallenge: 'x' }),
    ).toThrow(/http/);
    expect(normalizeOAuthScopes('a, b  c')).toEqual(['a', 'b', 'c']);
    expect(normalizeOAuthScopes(undefined)).toEqual([]);
  });

  it('parses token responses, expiry and form bodies', () => {
    const now = Date.parse('2026-12-15T10:00:00.000Z');
    const tokens = parseTokenResponse(
      { access_token: 'at', token_type: 'Bearer', expires_in: 60, refresh_token: 'rt', scope: 'mcp.read' },
      now,
    );
    expect(tokens).toEqual({
      accessToken: 'at',
      tokenType: 'Bearer',
      refreshToken: 'rt',
      expiresAt: '2026-12-15T10:01:00.000Z',
      scope: 'mcp.read',
    });
    expect(isOAuthTokenExpired(tokens.expiresAt, now + 35_000)).toBe(true); // 30s skew
    expect(isOAuthTokenExpired(tokens.expiresAt, now)).toBe(false);
    expect(isOAuthTokenExpired(null, now)).toBe(false);
    expect(() => parseTokenResponse({ error: 'invalid_grant' })).toThrow(/invalid_grant/);
    const body = buildTokenRequestBody({ grantType: 'authorization_code', clientId: 'c', code: 'x', redirectUri: 'http://127.0.0.1/cb', codeVerifier: 'v', clientSecret: 's' });
    expect(body).toBe('grant_type=authorization_code&client_id=c&code=x&redirect_uri=http%3A%2F%2F127.0.0.1%2Fcb&code_verifier=v&client_secret=s');
    expect(buildTokenRequestBody({ grantType: 'refresh_token', clientId: 'c', refreshToken: 'r' })).toBe('grant_type=refresh_token&client_id=c&refresh_token=r');
    expect(() => buildTokenRequestBody({ grantType: 'refresh_token', clientId: 'c' })).toThrow(/Refresh token/);
  });

  it('parses discovery metadata, callbacks and vault slugs', () => {
    expect(
      parseOAuthMetadata({
        authorization_endpoint: 'https://a/auth',
        token_endpoint: 'https://a/token',
        registration_endpoint: 'https://a/register',
        scopes_supported: ['mcp'],
      }),
    ).toEqual({
      authorizationEndpoint: 'https://a/auth',
      tokenEndpoint: 'https://a/token',
      registrationEndpoint: 'https://a/register',
      scopesSupported: ['mcp'],
    });
    expect(parseOAuthCallback('/callback?code=c1&state=s1')).toEqual({ code: 'c1', state: 's1' });
    expect(parseOAuthCallback('/callback?error=access_denied&error_description=nope')).toMatchObject({
      error: 'access_denied',
      errorDescription: 'nope',
    });
    expect(oauthKeySlug('My MCP Server!')).toBe('my-mcp-server');
  });
});

describe('S22c-I McpOAuthHost: DCR + PKCE + loopback callback + vault + refresh', () => {
  const dirs: string[] = [];
  const servers: http.Server[] = [];
  const hosts: McpOAuthHost[] = [];
  afterEach(async () => {
    for (const h of hosts.splice(0)) h.dispose();
    for (const s of servers.splice(0)) {
      s.closeAllConnections?.();
      await new Promise<void>((r) => s.close(() => r()));
    }
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  it('registers a client, verifies PKCE at the token endpoint, stores secrets only in the vault and refreshes', async () => {
    const log: string[] = [];
    let challenge = '';
    let clientSecret = '';
    let lastVerifier = '';
    let accessCount = 0;

    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const json = (status: number, body: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (req.method === 'GET' && url.pathname === '/.well-known/oauth-authorization-server') {
        const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
        json(200, {
          issuer: base,
          authorization_endpoint: `${base}/authorize`,
          token_endpoint: `${base}/token`,
          registration_endpoint: `${base}/register`,
        });
        return;
      }
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        if (req.method === 'POST' && url.pathname === '/register') {
          const body = JSON.parse(raw || '{}');
          log.push('register');
          if (!Array.isArray(body.redirect_uris) || !body.redirect_uris[0].startsWith('http://127.0.0.1:')) {
            json(400, { error: 'invalid_redirect_uri' });
            return;
          }
          clientSecret = 'mock-client-secret';
          json(201, { client_id: 'mock-client', client_secret: clientSecret, redirect_uris: body.redirect_uris });
          return;
        }
        if (req.method === 'GET' && url.pathname === '/authorize') {
          log.push('authorize');
          const q = url.searchParams;
          const ok =
            q.get('response_type') === 'code' &&
            q.get('client_id') === 'mock-client' &&
            q.get('code_challenge_method') === 'S256' &&
            Boolean(q.get('code_challenge')) &&
            Boolean(q.get('redirect_uri')) &&
            q.get('scope') === 'mcp.read';
          if (!ok) {
            res.writeHead(400);
            res.end('bad authorize request');
            return;
          }
          challenge = q.get('code_challenge') || '';
          const redirect = new URL(q.get('redirect_uri')!);
          redirect.searchParams.set('code', 'mock-code');
          redirect.searchParams.set('state', q.get('state') || '');
          res.writeHead(302, { Location: redirect.toString() });
          res.end();
          return;
        }
        if (req.method === 'POST' && url.pathname === '/token') {
          const params = new URLSearchParams(raw);
          if (params.get('grant_type') === 'authorization_code') {
            const verifier = params.get('code_verifier') || '';
            lastVerifier = verifier;
            const computed = base64Url(crypto.createHash('sha256').update(verifier, 'ascii').digest());
            if (params.get('code') !== 'mock-code' || computed !== challenge || params.get('client_secret') !== clientSecret) {
              json(400, { error: 'invalid_grant' });
              return;
            }
            log.push('exchange');
            accessCount += 1;
            json(200, { access_token: `access-${accessCount}`, token_type: 'Bearer', expires_in: 3600, refresh_token: 'refresh-1' });
            return;
          }
          if (params.get('grant_type') === 'refresh_token') {
            if (params.get('refresh_token') !== 'refresh-1' || params.get('client_secret') !== clientSecret) {
              json(400, { error: 'invalid_grant' });
              return;
            }
            log.push('refresh');
            accessCount += 1;
            json(200, { access_token: `access-${accessCount}`, token_type: 'Bearer', expires_in: 3600 });
            return;
          }
          json(400, { error: 'unsupported_grant_type' });
          return;
        }
        res.writeHead(404);
        res.end();
      });
    });
    servers.push(server);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const port = (server.address() as { port: number }).port;
    const serverUrl = `http://127.0.0.1:${port}/mcp`;

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-oauth-'));
    dirs.push(dir);
    const stateFile = path.join(dir, 'mcp-oauth.json');
    const store = new Map<string, string>();
    const envTokens: Array<string | null> = [];
    const host = new McpOAuthHost({
      stateFile,
      vault: {
        get: (id) => store.get(id),
        set: (id, value) => {
          store.set(id, value);
        },
        delete: (id) => store.delete(id),
      },
      openAuthUrl: (authUrl) => {
        // Simulates the user's browser: follows the mock 302 to the loopback callback and back.
        const u = new URL(authUrl);
        expect(u.origin).toBe(`http://127.0.0.1:${port}`);
        void fetch(authUrl, { redirect: 'follow' })
          .then((r) => r.text())
          .then((html) => {
            expect(html).toContain('Authorization complete');
          })
          .catch(() => undefined);
      },
      onAccessToken: (_name, token) => {
        envTokens.push(token);
      },
    });
    hosts.push(host);
    host.setServerConfig('Mock OAuth', {
      authMode: 'oauth',
      oauth: { enabled: true, scopes: ['mcp.read'] },
    });
    expect(host.getStatus('Mock OAuth')).toMatchObject({ configured: true, authorized: false, authMode: 'oauth', hasRefreshToken: false });
    // Saving without authorization is valid:
    expect(fs.readFileSync(stateFile, 'utf8')).not.toContain('access');
    const res = await host.authorize('Mock OAuth', serverUrl);
    expect(res).toEqual({ ok: true, pending: true });
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline && !host.getStatus('Mock OAuth').authorized) {
      await new Promise((r) => setTimeout(r, 50));
    }
    const st = host.getStatus('Mock OAuth');
    expect(st).toMatchObject({ configured: true, authorized: true, hasRefreshToken: true, authMode: 'oauth' });
    expect(log).toEqual(['register', 'authorize', 'exchange']);
    expect(lastVerifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(store.get('mcp-oauth:mock-oauth:access')).toBe('access-1');
    expect(store.get('mcp-oauth:mock-oauth:refresh')).toBe('refresh-1');
    expect(store.get('mcp-oauth:mock-oauth:secret')).toBe('mock-client-secret');
    expect(envTokens).toEqual(['access-1']);
    // State file keeps only non-secret config: no tokens or client secret on disk.
    const stateText = fs.readFileSync(stateFile, 'utf8');
    expect(stateText).toContain('mock-client');
    expect(stateText).not.toContain('access-1');
    expect(stateText).not.toContain('refresh-1');
    expect(stateText).not.toContain('mock-client-secret');
    expect(stateText).not.toContain(lastVerifier);

    // Refresh uses the stored refresh token and rotates the access token.
    const refreshed = await host.refresh('Mock OAuth', serverUrl);
    expect(refreshed.authorized).toBe(true);
    expect(store.get('mcp-oauth:mock-oauth:access')).toBe('access-2');
    expect(log).toEqual(['register', 'authorize', 'exchange', 'refresh']);

    // Clear removes tokens from vault and env but keeps the OAuth configuration.
    const cleared = host.clear('Mock OAuth');
    expect(cleared).toMatchObject({ configured: true, authorized: false, hasRefreshToken: false });
    expect(store.has('mcp-oauth:mock-oauth:access')).toBe(false);
    expect(store.has('mcp-oauth:mock-oauth:refresh')).toBe(false);
    expect(envTokens[envTokens.length - 1]).toBeNull();
    expect(host.getAccessToken('Mock OAuth')).toBeUndefined();
  });
});
