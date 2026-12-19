import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { upstreamUrl } from '../shared/modelEndpoint';
import { isOpenCodeGoUrl, resolveOpenCodeGoPath } from '../shared/opencodeGo';
import { isGooseThinkingEffort } from './effortMapping';
import type { ThinkingEffort } from '../shared/settings';

export type ProxyProtocol = 'openai' | 'openai-responses' | 'anthropic';

export interface ProxyTarget {
  baseUrl: string;
  apiKey: string;
  /** Default 'openai': Bearer auth. 'anthropic': x-api-key + anthropic-version. */
  protocol?: ProxyProtocol;
  /** A local server that takes no key: the proxy forwards without an auth header. */
  noAuth?: boolean;
}

/** Where goose's request lands below the provider prefix, per protocol. */
export function proxyBasePath(protocol: ProxyProtocol): string {
  if (protocol === 'openai-responses') return 'responses';
  if (protocol === 'anthropic') return 'v1/messages';
  return 'chat/completions';
}

/** The user's Base URL + the path goose asked for; `…/v1` + `v1/messages` is joined once. */
export function joinUpstream(baseUrl: string, rest: string): string {
  const mapped = resolveOpenCodeGoPath(baseUrl, rest);
  if (mapped) return upstreamUrl(baseUrl, mapped);
  const tail = rest.replace(/^\/+/, '');
  if (/\/v1\/?$/i.test(baseUrl.trim()) && /^v1\//i.test(tail)) return upstreamUrl(baseUrl, tail.slice(3));
  return upstreamUrl(baseUrl, tail);
}

export interface ModelProxyOptions {
  /** Looks the provider up at request time, so edits and deletions apply without restarting goose. */
  resolve: (providerId: string) => ProxyTarget | null;
  upstreamTimeoutMs?: number;
  /** Returns stable `ses_…` identifier for the current Skein task (used only for OpenCode Go). */
  getOpenCodeSessionId?: () => string | null;
  /** Allow loopback mock `/inference/go/*` in `QODER_E2E=1` runs. */
  allowLoopbackOpenCodeGo?: boolean;
  /** S29-K1: per-session effort for custom providers (goose does not apply custom model reasoning). */
  resolveEffort?: (providerId: string, sessionId: string, model: string) => ThinkingEffort | null;
}

export function reasoningEffortWireValue(effort: ThinkingEffort): string {
  return effort === 'off' ? 'none' : effort;
}

/** Adds the selected effort to an OpenAI chat-completions JSON body; returns null when unchanged. */
export function applyEffortToChatBody(text: string, effort: ThinkingEffort): string | null {
  if (!isGooseThinkingEffort(effort)) return null;
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return null;
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const obj = payload as Record<string, unknown>;
  if (typeof obj.model !== 'string' || !obj.model) return null;
  const wire = reasoningEffortWireValue(effort);
  if (obj.reasoning_effort === wire) return null;
  obj.reasoning_effort = wire;
  return JSON.stringify(obj);
}

export function resolveEffortForBody(
  text: string,
  resolveEffort: ModelProxyOptions['resolveEffort'],
  providerId: string,
  sessionId: string,
): ThinkingEffort | null {
  if (!resolveEffort) return null;
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return null;
  }
  const model = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as Record<string, unknown>).model
    : undefined;
  if (typeof model !== 'string' || !model.trim()) return null;
  const effort = resolveEffort(providerId, sessionId, model);
  return isGooseThinkingEffort(effort) ? effort : null;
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
  'x-opencode-session',
  'agent-session-id',
  'agent-tool-call-request-id',
]);

/**
 * Loopback proxy between goose and a user's model endpoint (OpenAI Chat Completions, OpenAI
 * Responses or Anthropic Messages). goose is configured with
 * http://127.0.0.1:<port>/<run token>/p/<providerId>/… and no key; the proxy adds the key from the
 * vault the way the protocol wants it (Bearer, or x-api-key for Anthropic) and streams the answer back.
 * The run token keeps other local processes from using the keys through this port.
 */
export class ModelProxy {
  private readonly resolve: ModelProxyOptions['resolve'];
  private readonly upstreamTimeoutMs: number;
  private readonly getOpenCodeSessionId?: ModelProxyOptions['getOpenCodeSessionId'];
  private readonly allowLoopbackOpenCodeGo: boolean;
  private readonly resolveEffort?: ModelProxyOptions['resolveEffort'];
  private readonly token = crypto.randomBytes(24).toString('hex');
  private server: http.Server | undefined;
  private port = 0;
  private starting: Promise<number> | undefined;

  constructor(options: ModelProxyOptions) {
    this.resolve = options.resolve;
    this.upstreamTimeoutMs = options.upstreamTimeoutMs ?? 10 * 60_000;
    this.getOpenCodeSessionId = options.getOpenCodeSessionId;
    this.allowLoopbackOpenCodeGo = Boolean(options.allowLoopbackOpenCodeGo);
    this.resolveEffort = options.resolveEffort;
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
  public endpointFor(providerId: string, protocol: ProxyProtocol = 'openai'): { apiUrl: string; basePath: string } {
    if (!this.port) throw new Error('Model proxy is not running');
    return {
      apiUrl: `http://127.0.0.1:${this.port}`,
      basePath: `${this.token}/p/${encodeURIComponent(providerId)}/${proxyBasePath(protocol)}`,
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
    if (!target.apiKey && !target.noAuth) {
      this.fail(res, 401, `The API key for "${providerId}" is missing. Open Settings → Models and edit the model.`);
      return;
    }

    let upstream: URL;
    try {
      upstream = new URL(joinUpstream(target.baseUrl, rest.slice(slash + 1)));
    } catch {
      this.fail(res, 502, 'The model Base URL is invalid');
      return;
    }

    const headers: http.OutgoingHttpHeaders = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (v !== undefined && !HOP_BY_HOP.has(k.toLowerCase())) headers[k] = v;
    }
    if (!target.noAuth && target.apiKey) {
      if (target.protocol === 'anthropic') {
        headers['x-api-key'] = target.apiKey;
        if (!headers['anthropic-version']) headers['anthropic-version'] = '2023-06-01';
      } else {
        headers.authorization = `Bearer ${target.apiKey}`;
      }
    }
    if (isOpenCodeGoUrl(upstream, { allowLoopbackE2E: this.allowLoopbackOpenCodeGo })) {
      const ocSession = this.getOpenCodeSessionId?.()?.trim();
      headers['x-opencode-session'] =
        ocSession && ocSession.startsWith('ses_')
          ? ocSession
          : `ses_${crypto.randomBytes(12).toString('hex')}`;
    }

    const transport = upstream.protocol === 'https:' ? https : http;
    let upstreamReq: http.ClientRequest | null = null;
    const sendUpstream = (body?: string | Buffer): void => {
      const sendHeaders: http.OutgoingHttpHeaders = { ...headers };
      if (body !== undefined) {
        const buf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
        sendHeaders['content-length'] = buf.length;
        const upReq = transport.request(
          upstream,
          { method: req.method, headers: sendHeaders, timeout: this.upstreamTimeoutMs },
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
        upstreamReq = upReq;
        this.attachUpstreamErrors(upReq, res, upstream);
        upReq.end(buf);
        return;
      }
      const upReq = transport.request(
        upstream,
        { method: req.method, headers: sendHeaders, timeout: this.upstreamTimeoutMs },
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
      upstreamReq = upReq;
      this.attachUpstreamErrors(upReq, res, upstream);
      req.pipe(upReq);
    };
    res.on('close', () => {
      if (!res.writableFinished) upstreamReq?.destroy();
    });

    const rawSessionId = req.headers['agent-session-id'];
    const sessionId = Array.isArray(rawSessionId) ? rawSessionId[0] : rawSessionId;
    const canPatchEffort =
      Boolean(this.resolveEffort) &&
      req.method === 'POST' &&
      typeof sessionId === 'string' &&
      sessionId.trim().length > 0 &&
      //chat/completions$/i.test(upstream.pathname) &&
      String(req.headers['content-type'] || '').toLowerCase().includes('json');
    if (!canPatchEffort) {
      sendUpstream();
      return;
    }
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    req.on('error', () => {
      if (!res.headersSent) this.fail(res, 400, 'Request aborted');
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      let outBody = raw;
      const effort = resolveEffortForBody(raw, this.resolveEffort, providerId, sessionId.trim());
      if (effort) {
        const patched = applyEffortToChatBody(raw, effort);
        if (patched !== null) outBody = patched;
      }
      sendUpstream(outBody);
    });
  }

  private attachUpstreamErrors(
    upReq: http.ClientRequest,
    res: http.ServerResponse,
    upstream: URL,
  ): void {
    upReq.on('timeout', () => upReq.destroy(new Error('upstream timeout')));
    upReq.on('error', (err) => {
      if (!res.headersSent) this.fail(res, 502, `Could not reach ${upstream.host}: ${err.message}`);
      else res.destroy();
    });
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
