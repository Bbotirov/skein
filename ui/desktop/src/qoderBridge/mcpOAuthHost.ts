// S22c-I MCP OAuth host: dynamic client registration + PKCE (S256), loopback callback, token exchange,
// refresh and vault storage. Tokens and client secrets never reach the renderer or the state file.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { writeUtf8NoBomAtomic } from './providerConfig';
import {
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
  type OAuthServerMetadata,
  type TokenSet,
} from '../shared/mcpOAuth';
import type { McpAuthMode, McpOAuthConfig, McpOAuthInput, McpOAuthStatus } from '../shared/mcp';
import { listenOnLoopback } from '../loopbackListen';

export interface McpOAuthVault {
  get(id: string): string | undefined;
  set(id: string, value: string): void;
  delete(id: string): boolean;
}

export interface McpOAuthHostOptions {
  stateFile: string;
  vault: McpOAuthVault;
  openAuthUrl: (url: string) => Promise<void> | void;
  /** Mirrors the access token into the MCP bearer env secret (or removes it when null). */
  onAccessToken: (serverName: string, token: string | null) => void | Promise<void>;
  onStatusChanged?: (serverName: string) => void;
  fetchImpl?: typeof fetch;
  now?: () => number;
  callbackTimeoutMs?: number;
}

interface StoredOAuthServer {
  name: string;
  authMode: McpAuthMode;
  authUrl?: string;
  tokenUrl?: string;
  registerUrl?: string;
  clientId?: string;
  scopes?: string[];
  accessExpiresAt?: string | null;
  authorizedAt?: string;
  hasRefreshToken?: boolean;
}

interface StateFile {
  version: 1;
  servers: Record<string, StoredOAuthServer>;
}

interface CallbackServer {
  redirectUri: string;
  waitForCode: (expectedState: string, timeoutMs: number) => Promise<string>;
  close: () => Promise<void>;
}

const CALLBACK_PATH = '/callback';

export class McpOAuthHost {
  private readonly opts: McpOAuthHostOptions;
  private readonly stateFile: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly callbackTimeoutMs: number;
  private servers: Record<string, StoredOAuthServer> = {};
  private readonly authorizing = new Set<string>();
  private readonly lastErrors = new Map<string, string>();
  private readonly callbacks = new Set<CallbackServer>();

  constructor(options: McpOAuthHostOptions) {
    this.opts = options;
    this.stateFile = path.resolve(options.stateFile);
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
    this.callbackTimeoutMs = options.callbackTimeoutMs ?? 180_000;
    this.servers = this.load();
  }

  private load(): Record<string, StoredOAuthServer> {
    try {
      const raw = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')) as Partial<StateFile>;
      if (raw && raw.version === 1 && raw.servers && typeof raw.servers === 'object') return { ...raw.servers };
    } catch {
      // missing or unreadable state: start empty
    }
    return {};
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.stateFile), { recursive: true });
    const file: StateFile = { version: 1, servers: this.servers };
    writeUtf8NoBomAtomic(this.stateFile, `${JSON.stringify(file, null, 2)}\n`);
  }

  private vaultId(name: string, kind: 'access' | 'refresh' | 'secret'): string {
    return `mcp-oauth:${oauthKeySlug(name)}:${kind}`;
  }

  private emit(name: string): void {
    try {
      this.opts.onStatusChanged?.(name);
    } catch {
      // listener errors never break the flow
    }
  }

  private updateServer(name: string, patch: Partial<StoredOAuthServer>): void {
    const prev = this.servers[name] ?? { name, authMode: 'none' as McpAuthMode };
    const next: StoredOAuthServer = { ...prev, ...patch, name };
    this.servers = { ...this.servers, [name]: next };
    this.save();
  }

  public hasServer(name: string): boolean {
    return Boolean(this.servers[name]);
  }

  public getServerView(name: string): { authMode: McpAuthMode; oauth?: McpOAuthConfig } | undefined {
    const s = this.servers[name];
    if (!s) return undefined;
    const oauth: McpOAuthConfig | undefined =
      s.authMode === 'oauth'
        ? {
            enabled: true,
            ...(s.authUrl ? { authUrl: s.authUrl } : {}),
            ...(s.tokenUrl ? { tokenUrl: s.tokenUrl } : {}),
            ...(s.registerUrl ? { registerUrl: s.registerUrl } : {}),
            ...(s.clientId ? { clientId: s.clientId } : {}),
            ...(s.scopes?.length ? { scopes: [...s.scopes] } : {}),
          }
        : undefined;
    return { authMode: s.authMode, ...(oauth ? { oauth } : {}) };
  }

  public getStatus(name: string): McpOAuthStatus {
    const s = this.servers[name];
    const authMode = s?.authMode ?? 'none';
    const configured = authMode === 'oauth';
    const access = configured ? this.opts.vault.get(this.vaultId(name, 'access')) : undefined;
    const authorized = Boolean(access);
    const expired = authorized && isOAuthTokenExpired(s?.accessExpiresAt, this.now());
    const lastError = this.lastErrors.get(name);
    return {
      configured,
      authorized,
      hasRefreshToken: configured && Boolean(this.opts.vault.get(this.vaultId(name, 'refresh'))),
      ...(s?.accessExpiresAt ? { expiresAt: s.accessExpiresAt } : {}),
      ...(expired ? { expired: true } : {}),
      authorizing: this.authorizing.has(name),
      authMode,
      ...(s?.clientId ? { clientId: s.clientId } : {}),
      ...(s?.scopes?.length ? { scopes: [...s.scopes] } : {}),
      ...(lastError ? { lastError } : {}),
    };
  }

  public getAccessToken(name: string): string | undefined {
    const s = this.servers[name];
    if (!s || s.authMode !== 'oauth') return undefined;
    return this.opts.vault.get(this.vaultId(name, 'access'));
  }

  /** Called when a server is added or edited. A blank client secret keeps the stored one. */
  public setServerConfig(name: string, input: { authMode?: McpAuthMode; oauth?: McpOAuthInput }): void {
    const prev = this.servers[name] ?? { name, authMode: 'none' as McpAuthMode };
    const oauth = input.oauth;
    const authMode: McpAuthMode = input.authMode ?? (oauth?.enabled ? 'oauth' : oauth ? prev.authMode : prev.authMode);
    const patch: Partial<StoredOAuthServer> = { authMode };
    if (oauth) {
      if (oauth.authUrl !== undefined) patch.authUrl = oauth.authUrl.trim() || undefined;
      if (oauth.tokenUrl !== undefined) patch.tokenUrl = oauth.tokenUrl.trim() || undefined;
      if (oauth.registerUrl !== undefined) patch.registerUrl = oauth.registerUrl.trim() || undefined;
      if (oauth.clientId !== undefined) patch.clientId = oauth.clientId.trim() || undefined;
      if (oauth.scopes !== undefined) {
        const scopes = normalizeOAuthScopes(oauth.scopes);
        patch.scopes = scopes.length ? scopes : undefined;
      }
      if (typeof oauth.clientSecret === 'string' && oauth.clientSecret.trim()) {
        this.opts.vault.set(this.vaultId(name, 'secret'), oauth.clientSecret.trim());
      }
    }
    if (authMode !== 'oauth') {
      this.clearTokens(name, false);
    }
    this.lastErrors.delete(name);
    this.updateServer(name, patch);
  }

  public removeServer(name: string): void {
    this.opts.vault.delete(this.vaultId(name, 'access'));
    this.opts.vault.delete(this.vaultId(name, 'refresh'));
    this.opts.vault.delete(this.vaultId(name, 'secret'));
    const next = { ...this.servers };
    delete next[name];
    this.servers = next;
    this.save();
    this.lastErrors.delete(name);
    this.authorizing.delete(name);
    try {
      void this.opts.onAccessToken(name, null);
    } catch {
      // best effort
    }
  }

  public renameServer(oldName: string, newName: string): void {
    if (oldName === newName) return;
    const prev = this.servers[oldName];
    if (!prev) return;
    for (const kind of ['access', 'refresh', 'secret'] as const) {
      const value = this.opts.vault.get(this.vaultId(oldName, kind));
      if (value !== undefined) {
        this.opts.vault.set(this.vaultId(newName, kind), value);
        this.opts.vault.delete(this.vaultId(oldName, kind));
      }
    }
    const next = { ...this.servers, [newName]: { ...prev, name: newName } };
    delete next[oldName];
    this.servers = next;
    this.save();
    const err = this.lastErrors.get(oldName);
    if (err) {
      this.lastErrors.delete(oldName);
      this.lastErrors.set(newName, err);
    }
    try {
      void this.opts.onAccessToken(oldName, null);
      const token = this.opts.vault.get(this.vaultId(newName, 'access'));
      if (token) void this.opts.onAccessToken(newName, token);
    } catch {
      // best effort
    }
  }

  private clearTokens(name: string, emit = true): void {
    this.opts.vault.delete(this.vaultId(name, 'access'));
    this.opts.vault.delete(this.vaultId(name, 'refresh'));
    const prev = this.servers[name];
    if (prev) {
      this.servers = {
        ...this.servers,
        [name]: { ...prev, accessExpiresAt: undefined, authorizedAt: undefined, hasRefreshToken: false },
      };
      this.save();
    }
    this.authorizing.delete(name);
    this.lastErrors.delete(name);
    try {
      void this.opts.onAccessToken(name, null);
    } catch {
      // best effort
    }
    if (emit) this.emit(name);
  }

  public clear(name: string): McpOAuthStatus {
    this.clearTokens(name, true);
    return this.getStatus(name);
  }

  private async resolveMetadata(cfg: StoredOAuthServer, serverUrl: string | undefined): Promise<OAuthServerMetadata> {
    let meta: OAuthServerMetadata = {};
    if ((!cfg.authUrl || !cfg.tokenUrl || (!cfg.clientId && !cfg.registerUrl)) && serverUrl && /^https?:\/\//i.test(serverUrl)) {
      const u = new URL(serverUrl);
      const base = `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
      const candidates = [
        `${u.origin}/.well-known/oauth-authorization-server`,
        `${base}/.well-known/oauth-authorization-server`,
        `${u.origin}/.well-known/openid-configuration`,
      ];
      for (const candidate of candidates) {
        try {
          const resp = await this.fetchImpl(candidate, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
          if (!resp.ok) continue;
          const parsed = parseOAuthMetadata(await resp.json());
          if (parsed.authorizationEndpoint || parsed.tokenEndpoint) {
            meta = parsed;
            break;
          }
        } catch {
          // try the next well-known URL
        }
      }
    }
    return {
      authorizationEndpoint: cfg.authUrl || meta.authorizationEndpoint,
      tokenEndpoint: cfg.tokenUrl || meta.tokenEndpoint,
      registrationEndpoint: cfg.registerUrl || meta.registrationEndpoint,
      scopesSupported: meta.scopesSupported,
    };
  }

  private async dynamicRegister(registerUrl: string, redirectUri: string): Promise<{ clientId: string; clientSecret?: string }> {
    const resp = await this.fetchImpl(registerUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        client_name: 'Skein',
        redirect_uris: [redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'client_secret_post',
      }),
      signal: AbortSignal.timeout(15000),
    });
    let json: Record<string, unknown>;
    try {
      json = (await resp.json()) as Record<string, unknown>;
    } catch {
      json = {};
    }
    if (!resp.ok || typeof json.client_id !== 'string' || !json.client_id.trim()) {
      throw new Error(`Dynamic client registration failed (HTTP ${resp.status}): ${String(json.error ?? json.error_description ?? 'no client_id returned')}`);
    }
    return {
      clientId: json.client_id.trim(),
      ...(typeof json.client_secret === 'string' && json.client_secret.trim() ? { clientSecret: json.client_secret.trim() } : {}),
    };
  }

  private startCallbackServer(): Promise<CallbackServer> {
    return new Promise((resolve, reject) => {
      let resolveCode: ((code: string) => void) | null = null;
      let rejectCode: ((err: Error) => void) | null = null;
      let settled = false;
      let expectedState: string | null = null;
      let buffered: { state?: string; code: string } | null = null;

      const reply = (res: http.ServerResponse, status: number, title: string, message: string) => {
        res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head>` +
            `<body style="font-family:system-ui,sans-serif;background:#14161a;color:#eceef2;padding:40px"><h1>${title}</h1><p>${message}</p></body></html>`,
        );
      };

      const server = http.createServer((req, res) => {
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        if (req.method !== 'GET' || url.pathname !== CALLBACK_PATH) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }
        const parsed = parseOAuthCallback(String(req.url || '/'));
        if (parsed.error) {
          reply(res, 400, 'Authorization failed', 'You can close this tab and return to Skein.');
          if (!settled) {
            settled = true;
            rejectCode?.(new Error(parsed.errorDescription || parsed.error));
          }
          return;
        }
        if (!parsed.code) {
          reply(res, 400, 'Authorization failed', 'The callback did not include a code.');
          return;
        }
        if ((expectedState && parsed.state !== expectedState) || buffered) {
          reply(res, 400, 'Authorization failed', 'The callback state did not match this request.');
          return;
        }
        reply(res, 200, 'Authorization complete', 'You can close this tab and return to Skein.');
        if (expectedState) {
          if (!settled) {
            settled = true;
            resolveCode?.(parsed.code);
          }
        } else {
          buffered = { ...(parsed.state ? { state: parsed.state } : {}), code: parsed.code };
        }
      });

      server.once('error', reject);
      listenOnLoopback(server, () => {
        const addr = server.address();
        if (!addr || typeof addr === 'string') {
          server.close();
          reject(new Error('OAuth callback server has no port'));
          return;
        }
        const port = addr.port;
        const cb: CallbackServer = {
          redirectUri: `http://127.0.0.1:${port}${CALLBACK_PATH}`,
          waitForCode: (state, timeoutMs) =>
            new Promise<string>((resolveWait, rejectWait) => {
              expectedState = state;
              if (buffered) {
                if (buffered.state && buffered.state !== state) {
                  rejectWait(new Error('OAuth callback state mismatch'));
                  return;
                }
                settled = true;
                resolveWait(buffered.code);
                return;
              }
              const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                rejectWait(new Error('Authorization timed out waiting for the callback'));
              }, timeoutMs);
              timer.unref?.();
              resolveCode = (code) => {
                clearTimeout(timer);
                resolveWait(code);
              };
              rejectCode = (err) => {
                clearTimeout(timer);
                rejectWait(err);
              };
            }),
          close: () =>
            new Promise<void>((res) => {
              this.callbacks.delete(cb);
              if (!settled) {
                settled = true;
                resolveCode = null;
                rejectCode = null;
              }
              server.closeAllConnections?.();
              server.close(() => res());
            }),
        };
        this.callbacks.add(cb);
        resolve(cb);
      });
    });
  }

  private async exchangeCode(params: {
    tokenUrl: string;
    clientId: string;
    clientSecret?: string;
    code: string;
    redirectUri: string;
    codeVerifier: string;
  }): Promise<TokenSet> {
    const resp = await this.fetchImpl(params.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: buildTokenRequestBody({
        grantType: 'authorization_code',
        clientId: params.clientId,
        clientSecret: params.clientSecret || undefined,
        code: params.code,
        redirectUri: params.redirectUri,
        codeVerifier: params.codeVerifier,
      }),
      signal: AbortSignal.timeout(20000),
    });
    let json: unknown;
    try {
      json = await resp.json();
    } catch {
      json = {};
    }
    if (!resp.ok) {
      const raw = json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
      const reason = typeof raw.error === 'string' ? raw.error : `HTTP ${resp.status}`;
      const desc = typeof raw.error_description === 'string' ? `: ${raw.error_description}` : '';
      throw new Error(`Token exchange failed (${reason}${desc})`);
    }
    return parseTokenResponse(json, this.now());
  }

  private async storeTokens(name: string, tokens: TokenSet): Promise<void> {
    this.opts.vault.set(this.vaultId(name, 'access'), tokens.accessToken);
    if (tokens.refreshToken) this.opts.vault.set(this.vaultId(name, 'refresh'), tokens.refreshToken);
    await this.opts.onAccessToken(name, tokens.accessToken);
    this.updateServer(name, {
      accessExpiresAt: tokens.expiresAt ?? null,
      authorizedAt: new Date(this.now()).toISOString(),
      hasRefreshToken: Boolean(tokens.refreshToken || this.opts.vault.get(this.vaultId(name, 'refresh'))),
    });
  }

  /**
   * Starts the OAuth flow: resolves endpoints (configured or well-known), registers a client when needed,
   * opens the authorization page and completes the exchange in the background after the loopback callback.
   */
  public async authorize(name: string, serverUrl?: string): Promise<{ ok: true; pending: true }> {
    const cfg = this.servers[name];
    if (!cfg || cfg.authMode !== 'oauth') throw new Error('OAuth authorization is not configured for this server');
    if (this.authorizing.has(name)) return { ok: true, pending: true };
    this.authorizing.add(name);
    this.lastErrors.delete(name);
    this.emit(name);
    let cb: CallbackServer | null = null;
    let keepCallback = false;
    try {
      const meta = await this.resolveMetadata(cfg, serverUrl);
      if (!meta.authorizationEndpoint || !meta.tokenEndpoint) {
        throw new Error('OAuth endpoints not found. Fill in the authorization and token URLs or use a server with discovery.');
      }
      cb = await this.startCallbackServer();
      let clientId = cfg.clientId?.trim() || '';
      let clientSecret = this.opts.vault.get(this.vaultId(name, 'secret')) || '';
      if (!clientId) {
        const regUrl = cfg.registerUrl || meta.registrationEndpoint;
        if (!regUrl) throw new Error('OAuth client ID is missing and the server has no dynamic client registration endpoint');
        const reg = await this.dynamicRegister(regUrl, cb.redirectUri);
        clientId = reg.clientId;
        if (reg.clientSecret) {
          clientSecret = reg.clientSecret;
          this.opts.vault.set(this.vaultId(name, 'secret'), reg.clientSecret);
        }
        this.updateServer(name, { clientId });
      }
      const pkce = createPkcePair();
      const state = createOAuthState();
      const authUrl = buildAuthorizationUrl({
        authorizationEndpoint: meta.authorizationEndpoint,
        clientId,
        redirectUri: cb.redirectUri,
        state,
        codeChallenge: pkce.codeChallenge,
        scopes: cfg.scopes,
      });
      const callback = cb;
      const tokenUrl = meta.tokenEndpoint;
      keepCallback = true;
      const pending = this.waitAndExchange(name, callback, state, pkce.codeVerifier, tokenUrl, clientId, clientSecret);
      // Open the authorization page only after the callback server is listening; exchange continues in the background.
      await this.opts.openAuthUrl(authUrl);
      void pending.finally(() => {
        this.authorizing.delete(name);
        void callback.close().catch(() => undefined);
        this.emit(name);
      });
      return { ok: true, pending: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.lastErrors.set(name, msg);
      this.authorizing.delete(name);
      if (cb && !keepCallback) await cb.close().catch(() => undefined);
      this.emit(name);
      throw err;
    }
  }

  private async waitAndExchange(
    name: string,
    cb: CallbackServer,
    state: string,
    codeVerifier: string,
    tokenUrl: string,
    clientId: string,
    clientSecret: string,
  ): Promise<void> {
    try {
      const code = await cb.waitForCode(state, this.callbackTimeoutMs);
      const tokens = await this.exchangeCode({
        tokenUrl,
        clientId,
        clientSecret: clientSecret || undefined,
        code,
        redirectUri: cb.redirectUri,
        codeVerifier,
      });
      await this.storeTokens(name, tokens);
      this.lastErrors.delete(name);
    } catch (err) {
      this.lastErrors.set(name, err instanceof Error ? err.message : String(err));
    }
  }

  /** Refreshes the access token with the stored refresh token; throws when not possible. */
  public async refresh(name: string, serverUrl?: string): Promise<McpOAuthStatus> {
    const cfg = this.servers[name];
    if (!cfg || cfg.authMode !== 'oauth') throw new Error('OAuth is not configured for this server');
    const refreshToken = this.opts.vault.get(this.vaultId(name, 'refresh'));
    if (!refreshToken) throw new Error('No refresh token is stored for this server');
    const meta = await this.resolveMetadata(cfg, serverUrl);
    if (!meta.tokenEndpoint) throw new Error('Token URL is not configured');
    const clientId = cfg.clientId?.trim() || '';
    if (!clientId) throw new Error('OAuth client ID is missing');
    const clientSecret = this.opts.vault.get(this.vaultId(name, 'secret')) || '';
    const resp = await this.fetchImpl(meta.tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: buildTokenRequestBody({
        grantType: 'refresh_token',
        clientId,
        clientSecret: clientSecret || undefined,
        refreshToken,
      }),
      signal: AbortSignal.timeout(20000),
    });
    let json: unknown;
    try {
      json = await resp.json();
    } catch {
      json = {};
    }
    if (!resp.ok) {
      const raw = json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
      const reason = typeof raw.error === 'string' ? raw.error : `HTTP ${resp.status}`;
      throw new Error(`Token refresh failed (${reason})`);
    }
    const tokens = parseTokenResponse(json, this.now());
    await this.storeTokens(name, tokens);
    this.emit(name);
    return this.getStatus(name);
  }

  /** Returns a usable access token, refreshing an expired one when a refresh token exists. */
  public async getValidAccessToken(name: string, serverUrl?: string): Promise<string | undefined> {
    const cfg = this.servers[name];
    if (!cfg || cfg.authMode !== 'oauth') return undefined;
    const token = this.opts.vault.get(this.vaultId(name, 'access'));
    if (!token) return undefined;
    if (!isOAuthTokenExpired(cfg.accessExpiresAt, this.now())) return token;
    if (!this.opts.vault.get(this.vaultId(name, 'refresh'))) return undefined;
    try {
      await this.refresh(name, serverUrl);
      return this.opts.vault.get(this.vaultId(name, 'access'));
    } catch (err) {
      this.lastErrors.set(name, err instanceof Error ? err.message : String(err));
      this.emit(name);
      return undefined;
    }
  }

  /** Signs a loopback callback URL (used by unit tests of state validation). */
  public static callbackPath(): string {
    return CALLBACK_PATH;
  }

  public dispose(): void {
    for (const cb of [...this.callbacks]) void cb.close().catch(() => undefined);
    this.callbacks.clear();
    this.authorizing.clear();
  }
}
