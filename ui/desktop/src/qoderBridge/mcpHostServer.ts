import { fork, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import type { McpServer } from '@agentclientprotocol/sdk/unstable';
import { listenOnLoopback } from '../loopbackListen';

type JsonRpcId = string | number;

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: JsonRpcId | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string };
}

interface HostedServer {
  name: string;
  script: string;
  env: Record<string, string>;
  tools?: unknown;
}

interface PendingCall {
  key: string;
  clientId: JsonRpcId;
  finish: (message: JsonRpcMessage) => void;
}

type HostReply =
  | { type: 'message'; key: string; message: JsonRpcMessage }
  | { type: 'closed'; key: string; error: string };

interface StdioServer {
  name: string;
  command: string;
  args: string[];
  env: Array<{ name: string; value: string }>;
}

export interface McpHostOptions {
  hostScript: () => string;
  /** What `goose serve` would have passed down to a stdio server; read when a server is opened. */
  inheritedEnv: () => NodeJS.ProcessEnv;
  onError?: (message: string) => void;
  idleMs?: number;
}

const DEFAULT_IDLE_MS = 10 * 60_000;
const MAX_BODY_BYTES = 32 * 1024 * 1024;

const isStdio = (server: McpServer): server is McpServer & StdioServer =>
  'command' in server && Array.isArray((server as StdioServer).args);

// A worker thread's env is case-sensitive even on Windows, where the real one says `Path`.
const workerEnv = (env: NodeJS.ProcessEnv): Record<string, string> => {
  const defined = Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined);
  return Object.fromEntries([...defined.map(([name, value]) => [name.toUpperCase(), value]), ...defined]);
};

/**
 * Serves the bundled MCP servers over loopback HTTP from one shared child process, instead of
 * goose starting a separate process per server for every session.
 */
export class McpHostServer {
  private readonly token = crypto.randomBytes(32).toString('hex');
  private readonly servers = new Map<string, HostedServer>();
  private readonly pending = new Map<string, PendingCall>();
  private readonly opened = new Set<string>();
  private readonly idleMs: number;
  private server: http.Server | null = null;
  private port: number | null = null;
  private startPromise: Promise<number> | null = null;
  private child: ChildProcess | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private nextCallId = 1;

  constructor(private readonly options: McpHostOptions) {
    this.idleMs = options.idleMs ?? DEFAULT_IDLE_MS;
  }

  public ensureStarted(): Promise<number> {
    if (this.port !== null) return Promise.resolve(this.port);
    this.startPromise ??= new Promise<number>((resolve, reject) => {
      const server = http.createServer((req, res) => {
        this.handle(req, res).catch(() => {
          if (!res.headersSent) res.writeHead(400);
          res.end();
        });
      });
      server.once('error', (err) => {
        this.startPromise = null;
        reject(err);
      });
      listenOnLoopback(server, () => {
        const address = server.address();
        if (!address || typeof address === 'string') {
          this.startPromise = null;
          reject(new Error('Failed to bind the MCP host loopback server'));
          return;
        }
        this.server = server;
        this.port = address.port;
        resolve(address.port);
      });
    });
    return this.startPromise;
  }

  /** The HTTP form of a stdio config. The same server and env always give the same address. */
  public hosted(server: McpServer): McpServer {
    if (this.port === null || !isStdio(server) || server.args.length !== 1) return server;
    const env = Object.fromEntries(server.env.map(({ name, value }) => [name, value]));
    const script = server.args[0];
    const key = crypto.createHmac('sha256', this.token).update(JSON.stringify([script, env])).digest('hex').slice(0, 24);
    this.servers.set(key, { name: server.name, script, env });
    return {
      type: 'http',
      name: server.name,
      url: `http://127.0.0.1:${this.port}/${key}/${encodeURIComponent(server.name)}`,
      headers: [{ name: 'Authorization', value: `Bearer ${this.token}` }],
    };
  }

  public get childPid(): number | null {
    return this.child?.pid ?? null;
  }

  public async close(): Promise<void> {
    this.stopChild('Skein is closing');
    const server = this.server;
    this.server = null;
    this.port = null;
    this.startPromise = null;
    if (!server) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  private authorized(req: http.IncomingMessage): boolean {
    const given = Buffer.from(req.headers.authorization ?? '');
    const expected = Buffer.from(`Bearer ${this.token}`);
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (!this.authorized(req)) {
      res.writeHead(401).end();
      return;
    }
    const key = (req.url ?? '').split('/')[1] ?? '';
    const target = this.servers.get(key);
    if (!target) {
      res.writeHead(404).end();
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' }).end();
      return;
    }
    const message = JSON.parse(await readBody(req)) as JsonRpcMessage;
    if (message.id === undefined || message.id === null) {
      if (message.method === 'notifications/cancelled') this.cancelByClientId(key, message.params?.requestId);
      res.writeHead(202).end();
      return;
    }
    const clientId = message.id;
    const reply = (body: JsonRpcMessage) => {
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ...body, jsonrpc: '2.0', id: clientId }));
    };
    if (message.method === 'initialize') {
      // Answered here so a new session never waits for the server to load; loading starts now.
      if (!target.tools) this.open(key, target);
      reply({
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: target.name, version: '1.0.0' },
        },
      });
      return;
    }
    if (message.method === 'tools/list' && target.tools) {
      reply({ result: target.tools });
      return;
    }
    const finish = (body: JsonRpcMessage) => {
      if (message.method === 'tools/list' && body.result) target.tools = body.result;
      reply(body);
    };
    const callId = `h${this.nextCallId++}`;
    this.pending.set(callId, { key, clientId, finish });
    res.on('close', () => {
      if (this.pending.has(callId)) this.cancel(callId);
    });
    this.open(key, target);
    this.child?.send({ type: 'send', key, message: { ...message, id: callId } });
  }

  private cancelByClientId(key: string, clientId: unknown): void {
    const matches = [...this.pending].filter(([, call]) => call.key === key && call.clientId === clientId);
    // Sessions share a server and number their requests independently. When two of them have the
    // same number in flight, only the dropped connection tells which one was cancelled.
    if (matches.length === 1) this.cancel(matches[0][0], false);
  }

  private cancel(callId: string, forget = true): void {
    const call = this.pending.get(callId);
    if (!call) return;
    this.child?.send({ type: 'send', key: call.key, message: { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: callId } } });
    if (!forget) return;
    this.pending.delete(callId);
    this.armIdleTimer();
  }

  private open(key: string, target: HostedServer): void {
    this.armIdleTimer();
    const child = this.child ?? this.startChild();
    if (this.opened.has(key)) return;
    this.opened.add(key);
    child.send({ type: 'open', key, script: target.script, env: { ...workerEnv(this.options.inheritedEnv()), ...target.env } });
  }

  private startChild(): ChildProcess {
    // The script paths are only informative: they show in the process list what this process runs.
    const child = fork(this.options.hostScript(), [...new Set([...this.servers.values()].map((s) => s.script))], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      execArgv: [],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      windowsHide: true,
    } as Parameters<typeof fork>[2]);
    this.child = child;
    child.on('message', (raw) => this.onReply(raw as HostReply));
    const lost = (reason: string) => {
      if (this.child !== child) return;
      this.options.onError?.(`MCP host stopped: ${reason}`);
      this.forgetChild(reason);
    };
    child.on('error', (err) => lost(err.message));
    child.on('exit', (code) => lost(`exit code ${code}`));
    return child;
  }

  private onReply(reply: HostReply): void {
    if (reply.type === 'closed') {
      this.opened.delete(reply.key);
      const name = this.servers.get(reply.key)?.name ?? reply.key;
      this.options.onError?.(`MCP server ${name} stopped: ${reply.error}`);
      this.failCalls((call) => call.key === reply.key, `${name} stopped: ${reply.error}`);
      return;
    }
    const callId = String(reply.message.id ?? '');
    const call = this.pending.get(callId);
    if (!call) return;
    this.pending.delete(callId);
    this.armIdleTimer();
    call.finish(reply.message);
  }

  private failCalls(matches: (call: PendingCall) => boolean, message: string): void {
    for (const [callId, call] of this.pending) {
      if (!matches(call)) continue;
      this.pending.delete(callId);
      call.finish({ error: { code: -32603, message } });
    }
  }

  private forgetChild(reason: string): void {
    this.child = null;
    this.opened.clear();
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    this.failCalls(() => true, `MCP host stopped: ${reason}`);
  }

  private stopChild(reason: string): void {
    const child = this.child;
    if (!child) return;
    this.forgetChild(reason);
    if (child.connected) child.disconnect();
  }

  private armIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.pending.size === 0) this.stopChild('idle');
    }, this.idleMs);
    this.idleTimer.unref();
  }
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error('Request is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
