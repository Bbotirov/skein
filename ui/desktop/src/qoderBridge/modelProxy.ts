import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { upstreamUrl } from '../shared/modelEndpoint';

export interface ProxyTarget {
  baseUrl: string;
  apiKey: string;
}

export interface ModelProxyOptions {
  /** Looks the provider up at request time, so edits and deletions apply without restarting goose. */
  resolve: (providerId: string) => ProxyTarget | null;
  upstreamTimeoutMs?: number;
}

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'authorization',
  'x-api-key',
]);

/**
 * Loopback proxy between goose and a user's OpenAI-compatible endpoint. goose is configured with
 * http://127.0.0.1:<port>/<run token>/p/<providerId>/… and no key; the proxy adds
 * "Authorization: Bearer <key from the vault>" and streams the answer back untouched.
 * The run token keeps other local processes from using the keys through this port.
 */
export class ModelProxy {
  private readonly resolve: ModelProxyOptions['resolve'];
  private readonly upstreamTimeoutMs: number;
  private readonly token = crypto.randomBytes(24).toString('hex');
  private server: http.Server | undefined;
  private port = 0;
  private starting: Promise<number> | undefined;

  constructor(options: ModelProxyOptions) {
    this.resolve = options.resolve;
    this.upstreamTimeoutMs = options.upstreamTimeoutMs ?? 10 * 60_000;
  }

  public start(): Promise<number> {
    if (!this.starting) {
      this.starting = new Promise<number>((resolve, reject) => {
        const server = http.createServer((req, res) => this.handle(req, res));
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
          this.server = server;
          this.port = (server.address() as AddressInfo).port;
          resolve(this.port);
        });
      });
    }
    return this.starting;
  }

  public stop(): void {
    this.server?.close();
    this.server = undefined;
  }

  public isRunning(): boolean {
    return Boolean(this.server && this.port);
  }

  /** What goose's custom provider file gets: base_url and base_path. */
  public endpointFor(providerId: string): { apiUrl: string; basePath: string } {
    if (!this.port) throw new Error('Model proxy is not running');
    return {
      apiUrl: `http://127.0.0.1:${this.port}`,
      basePath: `${this.token}/p/${encodeURIComponent(providerId)}/chat/completions`,
    };
  }

  private handle(req: http.IncomingMessage, res: http.ServerResponse): void {
    const url = req.url ?? '/';
    const prefix = `/${this.token}/p/`;
    if (!url.startsWith(prefix)) {
      this.fail(res, 404, 'Not found');
      return;
    }
    const rest = url.slice(prefix.length);
    const slash = rest.indexOf('/');
    if (slash <= 0) {
      this.fail(res, 404, 'Not found');
      return;
    }
    const providerId = decodeURIComponent(rest.slice(0, slash));
    const target = this.resolve(providerId);
    if (!target) {
      this.fail(res, 404, `Model provider "${providerId}" is not configured in Skein`);
      return;
    }
    if (!target.apiKey) {
      this.fail(res, 401, `The API key for "${providerId}" is missing. Open Settings → Models and edit the model.`);
      return;
    }

    let upstream: URL;
    try {
      upstream = new URL(upstreamUrl(target.baseUrl, rest.slice(slash + 1)));
    } catch {
      this.fail(res, 502, 'The model Base URL is invalid');
      return;
    }

    const headers: http.OutgoingHttpHeaders = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (v !== undefined && !HOP_BY_HOP.has(k.toLowerCase())) headers[k] = v;
    }
    headers.authorization = `Bearer ${target.apiKey}`;

    const transport = upstream.protocol === 'https:' ? https : http;
    const upReq = transport.request(
      upstream,
      { method: req.method, headers, timeout: this.upstreamTimeoutMs },
      (upRes) => {
        const outHeaders: http.OutgoingHttpHeaders = {};
        for (const [k, v] of Object.entries(upRes.headers)) {
          if (v !== undefined && !['connection', 'keep-alive', 'transfer-encoding'].includes(k.toLowerCase())) {
            outHeaders[k] = v;
          }
        }
        res.writeHead(upRes.statusCode ?? 502, outHeaders);
        upRes.pipe(res);
      },
    );
    upReq.on('timeout', () => upReq.destroy(new Error('upstream timeout')));
    upReq.on('error', (err) => {
      if (!res.headersSent) this.fail(res, 502, `Could not reach ${upstream.host}: ${err.message}`);
      else res.destroy();
    });
    res.on('close', () => {
      if (!res.writableFinished) upReq.destroy();
    });
    req.pipe(upReq);
  }

  private fail(res: http.ServerResponse, status: number, message: string): void {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message, type: 'skein_proxy_error' } }));
  }
}
