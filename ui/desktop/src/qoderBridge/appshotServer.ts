import crypto from 'node:crypto';
import http from 'node:http';
import { listenOnLoopback } from '../loopbackListen';

export interface AppShotTrigger {
  modifier: string;
  at: string;
  remote: string;
}

export interface AppShotTriggerServerOptions {
  token: string;
  onTrigger: (trigger: AppShotTrigger) => void;
}

const MAX_BODY_BYTES = 4096;

/**
 * Loopback-only trigger endpoint for the AppShot keyboard helper. Every request must carry the
 * per-run token in X-Skein-Token; only POST /appshot-trigger is accepted. Bound to 127.0.0.1.
 */
export class AppShotTriggerServer {
  private readonly token: string;
  private readonly onTrigger: (trigger: AppShotTrigger) => void;
  private server: http.Server | null = null;
  private port: number | null = null;

  constructor(opts: AppShotTriggerServerOptions) {
    this.token = opts.token;
    this.onTrigger = opts.onTrigger;
  }

  public get url(): string | null {
    return this.port ? `http://127.0.0.1:${this.port}` : null;
  }

  public get info(): { url: string; token: string } | null {
    return this.port ? { url: `http://127.0.0.1:${this.port}`, token: this.token } : null;
  }

  private tokenMatches(header: string | string[] | undefined): boolean {
    const given = Array.isArray(header) ? header[0] : header;
    if (typeof given !== 'string') return false;
    const a = Buffer.from(given, 'utf8');
    const b = Buffer.from(this.token, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  public start(): Promise<{ url: string; port: number }> {
    if (this.server && this.port) return Promise.resolve({ url: `http://127.0.0.1:${this.port}`, port: this.port });
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        const urlPath = (req.url || '/').split('?')[0];
        if (urlPath !== '/appshot-trigger') {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end('{"ok":false,"error":"not found"}');
          return;
        }
        if (req.method !== 'POST') {
          res.writeHead(405, { 'Content-Type': 'application/json', Allow: 'POST' });
          res.end('{"ok":false,"error":"method not allowed"}');
          return;
        }
        if (!this.tokenMatches(req.headers['x-skein-token'])) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end('{"ok":false,"error":"forbidden"}');
          return;
        }
        let size = 0;
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        req.on('end', () => {
          let modifier = 'unknown';
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as { modifier?: unknown };
            if (typeof parsed.modifier === 'string') modifier = parsed.modifier.slice(0, 40);
          } catch {
            // empty/invalid body: still a valid trigger from the token holder
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end('{"ok":true}');
          try {
            this.onTrigger({
              modifier,
              at: new Date().toISOString(),
              remote: req.socket.remoteAddress ?? '',
            });
          } catch {
            // listener errors never break the endpoint
          }
        });
      });
      server.once('error', reject);
      listenOnLoopback(server, () => {
        const addr = server.address();
        if (!addr || typeof addr === 'string') {
          server.close();
          reject(new Error('AppShot trigger server has no port'));
          return;
        }
        this.server = server;
        this.port = addr.port;
        resolve({ url: `http://127.0.0.1:${addr.port}`, port: addr.port });
      });
    });
  }

  public close(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.port = null;
    if (!server) return Promise.resolve();
    return new Promise((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
  }
}
