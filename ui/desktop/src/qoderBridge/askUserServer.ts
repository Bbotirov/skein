import crypto from 'node:crypto';
import http from 'node:http';
import type { McpServer } from '@agentclientprotocol/sdk/unstable';
import type { AskUserOption, AskUserRequest, AskUserResponse } from '../shared/tools';
import { listenOnLoopback } from '../loopbackListen';

interface PendingAskUserEntry {
  request: AskUserRequest;
  resolve: (response: AskUserResponse) => void;
}

export class AskUserBridgeServer {
  private server: http.Server | null = null;
  private port: number | null = null;
  private startPromise: Promise<number> | null = null;
  private readonly token: string;
  private readonly onRequest: (req: AskUserRequest) => void;
  private readonly getSessionId?: () => string | null;
  private pending = new Map<string, PendingAskUserEntry>();

  constructor(options: {
    onRequest: (req: AskUserRequest) => void;
    getSessionId?: () => string | null;
  }) {
    this.token = crypto.randomBytes(32).toString('hex');
    this.onRequest = options.onRequest;
    this.getSessionId = options.getSessionId;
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
          reject(new Error('Failed to bind ask_user loopback server'));
          return;
        }
        this.server = server;
        this.port = addr.port;
        this.startPromise = null;
        resolve(addr.port);
      });
    });

    return this.startPromise;
  }

  public getPort(): number | null {
    return this.port;
  }

  public getMcpServerConfig(scriptPath: string): McpServer {
    if (this.port === null) {
      throw new Error('AskUserBridgeServer must be started before calling getMcpServerConfig');
    }
    return {
      name: 'ask_user',
      command: process.execPath,
      args: [scriptPath],
      env: [
        { name: 'ELECTRON_RUN_AS_NODE', value: '1' },
        { name: 'QODER_ASK_USER_PORT', value: String(this.port) },
        { name: 'QODER_ASK_USER_TOKEN', value: this.token },
      ],
    };
  }

  public respond(requestId: string, response: AskUserResponse): boolean {
    const entry = this.pending.get(requestId);
    if (!entry) return false;
    this.pending.delete(requestId);
    entry.resolve(response);
    return true;
  }

  public cancelAll(): void {
    for (const [id, entry] of this.pending.entries()) {
      this.pending.delete(id);
      entry.resolve({ cancelled: true, selectedOptions: [] });
    }
  }

  public async close(): Promise<void> {
    this.cancelAll();
    const srv = this.server;
    this.server = null;
    this.port = null;
    this.startPromise = null;
    if (!srv) return;
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });
  }

  private async handleHttpRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    if (req.method !== 'POST' || req.url !== '/ask') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    const auth = req.headers.authorization || '';
    const expected = `Bearer ${this.token}`;
    if (auth !== expected) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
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
          if (size > 1024 * 1024) {
            reject(new Error('Request body too large'));
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        req.on('end', () => resolve(chunks.join('')));
        req.on('error', reject);
      });
    } catch {
      if (!res.headersSent) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid request body' }));
      }
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawBody || '{}') as Record<string, unknown>;
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid JSON' }));
      return;
    }

    const question = typeof parsed.question === 'string' ? parsed.question.trim() : '';
    if (!question) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Missing question' }));
      return;
    }

    const rawOptions = Array.isArray(parsed.options) ? parsed.options : [];
    const options: AskUserOption[] = [];
    for (const item of rawOptions) {
      if (typeof item === 'string' && item.trim()) {
        options.push({ label: item.trim() });
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const label = typeof obj.label === 'string' ? obj.label.trim() : '';
        if (!label) continue;
        const description =
          typeof obj.description === 'string' && obj.description.trim()
            ? obj.description.trim()
            : undefined;
        options.push(description ? { label, description } : { label });
      }
    }

    const requestId = `ask-${crypto.randomUUID()}`;
    const askReq: AskUserRequest = {
      requestId,
      sessionId: this.getSessionId?.() ?? undefined,
      header:
        typeof parsed.header === 'string' && parsed.header.trim()
          ? parsed.header.trim()
          : undefined,
      question,
      options,
      multiSelect: Boolean(parsed.multiSelect),
      allowCustom: parsed.allowCustom !== false,
    };

    const response = await new Promise<AskUserResponse>((resolve) => {
      const cleanupClose = () => {
        if (this.pending.delete(requestId)) {
          resolve({ cancelled: true, selectedOptions: [] });
        }
      };
      req.on('close', () => {
        if (!res.writableEnded && req.destroyed) {
          cleanupClose();
        }
      });
      res.on('close', () => {
        if (!res.writableEnded) {
          cleanupClose();
        }
      });

      this.pending.set(requestId, {
        request: askReq,
        resolve: (answer) => resolve(answer),
      });
      this.onRequest(askReq);
    });

    if (!res.headersSent && !res.writableEnded) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(response));
    }
  }
}
