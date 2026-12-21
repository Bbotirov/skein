import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { McpServer } from '@agentclientprotocol/sdk/unstable';
import { BROWSER_TOKEN_TTL_MS, formatSnapshotForAgent } from '../shared/inAppBrowser';
import type { InAppBrowserHost } from './inAppBrowserHost';
import { listenOnLoopback } from '../loopbackListen';

export interface InAppBrowserBridgeOptions {
  host: InAppBrowserHost;
  getTokenRootDir: () => string;
  isAgentAllowed: () => boolean;
  ttlMs?: number;
  now?: () => number;
}

function timingSafeBearerEqual(header: string, expectedToken: string): boolean {
  const prefix = 'Bearer ';
  if (!header.startsWith(prefix)) return false;
  const actual = Buffer.from(header.slice(prefix.length), 'utf8');
  const expected = Buffer.from(expectedToken, 'utf8');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export class InAppBrowserBridgeServer {
  private server: http.Server | null = null;
  private port: number | null = null;
  private startPromise: Promise<number> | null = null;
  private readonly token: string;
  private readonly createdAt: number;
  private readonly expiresAt: number;
  private tokenFilePath: string | null = null;

  constructor(private readonly opts: InAppBrowserBridgeOptions) {
    const now = this.now();
    this.token = crypto.randomBytes(32).toString('hex');
    this.createdAt = now;
    this.expiresAt = now + (opts.ttlMs ?? BROWSER_TOKEN_TTL_MS);
  }

  private now(): number {
    return this.opts.now ? this.opts.now() : Date.now();
  }

  public getToken(): string {
    return this.token;
  }

  public getExpiresAt(): number {
    return this.expiresAt;
  }

  public getTokenFilePath(): string | null {
    return this.tokenFilePath;
  }

  public getPort(): number | null {
    return this.port;
  }

  private writeTokenFile(port: number): void {
    try {
      const dir = this.opts.getTokenRootDir();
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, 'browser-bridge.json');
      const payload = {
        port,
        token: this.token,
        pid: process.pid,
        createdAt: this.createdAt,
        expiresAt: this.expiresAt,
      };
      fs.writeFileSync(file, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
      this.tokenFilePath = file;
    } catch {
      this.tokenFilePath = null;
    }
  }

  private removeTokenFile(): void {
    if (!this.tokenFilePath) return;
    try {
      fs.rmSync(this.tokenFilePath, { force: true });
    } catch {
      // ignore cleanup error
    }
    this.tokenFilePath = null;
  }

  public async ensureStarted(): Promise<number> {
    if (this.port !== null && this.server) {
      return this.port;
    }
    if (this.startPromise) {
      return this.startPromise;
    }

    this.startPromise = new Promise<number>((resolve, reject) => {
      const server = http.createServer((req, res) => {
        void this.handleHttpRequest(req, res);
      });
      server.on('error', (err) => {
        if (!this.server) {
          this.startPromise = null;
          reject(err);
        }
      });
      listenOnLoopback(server, () => {
        const addr = server.address();
        if (!addr || typeof addr === 'string') {
          this.startPromise = null;
          reject(new Error('Failed to bind built-in browser loopback bridge'));
          return;
        }
        this.server = server;
        this.port = addr.port;
        this.startPromise = null;
        this.writeTokenFile(addr.port);
        resolve(addr.port);
      });
    });

    return this.startPromise;
  }

  public getMcpServerConfig(scriptPath: string, cwd: string, sessionId?: string): McpServer {
    if (this.port === null) {
      throw new Error('InAppBrowserBridgeServer must be started before calling getMcpServerConfig');
    }
    const env: Array<{ name: string; value: string }> = [
      { name: 'ELECTRON_RUN_AS_NODE', value: '1' },
      { name: 'SKEIN_BROWSER_PORT', value: String(this.port) },
      { name: 'SKEIN_BROWSER_TOKEN', value: this.token },
      { name: 'SKEIN_WORKSPACE', value: cwd },
    ];
    if (this.tokenFilePath) env.push({ name: 'SKEIN_BROWSER_TOKEN_FILE', value: this.tokenFilePath });
    if (sessionId) env.push({ name: 'SKEIN_SESSION_ID', value: sessionId });
    return {
      name: 'browser',
      command: process.execPath,
      args: [scriptPath],
      env,
    };
  }

  public async close(): Promise<void> {
    this.removeTokenFile();
    const srv = this.server;
    this.server = null;
    this.port = null;
    this.startPromise = null;
    if (!srv) return;
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });
  }

  private async handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (req.method !== 'POST' || req.url !== '/tool') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Not found' }));
      return;
    }

    if (this.now() >= this.expiresAt) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Browser bridge token expired' }));
      return;
    }

    const auth = String(req.headers.authorization ?? '');
    if (!timingSafeBearerEqual(auth, this.token)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
      return;
    }

    if (!this.opts.isAgentAllowed()) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: false,
          error: 'Built-in browser for the agent is turned off in Settings -> Built-in browser.',
        }),
      );
      return;
    }

    let rawBody: string;
    try {
      rawBody = await new Promise<string>((resolve, reject) => {
        let size = 0;
        const chunks: string[] = [];
        req.setEncoding('utf8');
        req.on('data', (chunk: string) => {
          size += chunk.length;
          if (size > 2 * 1024 * 1024) {
            reject(new Error('Request body too large'));
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        req.on('end', () => resolve(chunks.join('')));
        req.on('error', reject);
      });
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Invalid request body' }));
      }
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawBody || '{}') as Record<string, unknown>;
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Invalid JSON' }));
      return;
    }

    const tool = typeof parsed.tool === 'string' ? parsed.tool : '';
    const args = (parsed.args && typeof parsed.args === 'object' ? parsed.args : {}) as Record<string, unknown>;
    const sessionId = typeof parsed.sessionId === 'string' && parsed.sessionId ? parsed.sessionId : undefined;
    const cwd = typeof parsed.cwd === 'string' && parsed.cwd ? parsed.cwd : undefined;

    try {
      const text = await this.dispatchTool(tool, args, { sessionId, cwd });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, text }));
    } catch (err) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
    }
  }

  private async dispatchTool(
    tool: string,
    args: Record<string, unknown>,
    ctx: { sessionId?: string; cwd?: string },
  ): Promise<string> {
    const tabId = typeof args.tab === 'string' && args.tab.trim() ? args.tab.trim() : undefined;
    switch (tool) {
      case 'browser_navigate': {
        const url = typeof args.url === 'string' ? args.url : '';
        const res = await this.opts.host.navigate(url, tabId, { fromAgent: true, normalizeAddressBar: false });
        if (!res.ok) throw new Error(res.error || `Navigation failed for ${url}`);
        const active = res.snapshot.tabs.find((t) => t.id === res.snapshot.activeTabId);
        return `Navigated to ${active?.url || url}\nTitle: ${active?.title || '(untitled)'}\nTab: ${active?.id || ''}`;
      }
      case 'browser_snapshot': {
        const snap = await this.opts.host.snapshot(tabId);
        return formatSnapshotForAgent(snap);
      }
      case 'browser_read': {
        const format = args.format === 'markdown' ? 'markdown' : 'text';
        const res = await this.opts.host.read(format, tabId);
        return `Title: ${res.title}\nURL: ${res.url}\n\n${res.content}`;
      }
      case 'browser_click': {
        const res = await this.opts.host.click(
          {
            ref: typeof args.ref === 'string' ? args.ref : undefined,
            selector: typeof args.selector === 'string' ? args.selector : undefined,
            text: typeof args.text === 'string' ? args.text : undefined,
          },
          tabId,
        );
        return `${res.message}\nURL: ${res.url}\nTitle: ${res.title}`;
      }
      case 'browser_type': {
        const res = await this.opts.host.type(
          {
            ref: typeof args.ref === 'string' ? args.ref : undefined,
            selector: typeof args.selector === 'string' ? args.selector : undefined,
            text: typeof args.text === 'string' ? args.text : '',
            submit: Boolean(args.submit),
          },
          tabId,
        );
        return `${res.message}\nURL: ${res.url}\nTitle: ${res.title}`;
      }
      case 'browser_press': {
        const key = typeof args.key === 'string' ? args.key : '';
        if (!key.trim()) throw new Error('key is required');
        const res = await this.opts.host.press(key, tabId);
        return `${res.message}\nURL: ${res.url}`;
      }
      case 'browser_scroll': {
        const res = await this.opts.host.scroll(
          {
            delta: typeof args.delta === 'number' ? args.delta : undefined,
            deltaY: typeof args.deltaY === 'number' ? args.deltaY : undefined,
            deltaX: typeof args.deltaX === 'number' ? args.deltaX : undefined,
          },
          tabId,
        );
        return res.message;
      }
      case 'browser_back': {
        const snap = await this.opts.host.back(tabId, { fromAgent: true });
        const active = snap.tabs.find((t) => t.id === snap.activeTabId);
        return `Navigated back to ${active?.url || '(none)'}`;
      }
      case 'browser_forward': {
        const snap = await this.opts.host.forward(tabId, { fromAgent: true });
        const active = snap.tabs.find((t) => t.id === snap.activeTabId);
        return `Navigated forward to ${active?.url || '(none)'}`;
      }
      case 'browser_reload': {
        const snap = await this.opts.host.reload(tabId, { fromAgent: true });
        const active = snap.tabs.find((t) => t.id === snap.activeTabId);
        return `Reloaded ${active?.url || '(none)'}`;
      }
      case 'browser_screenshot': {
        const name = typeof args.name === 'string' ? args.name : undefined;
        const shot = await this.opts.host.screenshot(name, tabId, ctx.sessionId, ctx.cwd);
        return `Saved browser screenshot: ${shot.path}\nPage: ${shot.title}\nURL: ${shot.url}\nSize: ${shot.width}x${shot.height}`;
      }
      case 'browser_tabs': {
        const action = String(args.action || 'list') as 'new' | 'list' | 'switch' | 'close';
        const url = typeof args.url === 'string' ? args.url : undefined;
        const res = await this.opts.host.tabsAction(action, tabId, url);
        if (!res.ok) throw new Error(res.error || 'Tab action failed');
        const lines = res.tabs.map(
          (t) => `${t.id === res.activeTabId ? '*' : '-'} [${t.id}] ${t.title || 'New Tab'} (${t.url})`,
        );
        return `Tabs (${res.tabs.length}):\n${lines.join('\n') || '(none)'}`;
      }
      case 'browser_close': {
        if (tabId) {
          this.opts.host.closeTab(tabId);
          return `Closed browser tab ${tabId}`;
        }
        this.opts.host.closePanel();
        return 'Closed built-in browser panel';
      }
      default:
        throw new Error(`Unknown browser tool: ${tool}`);
    }
  }
}
