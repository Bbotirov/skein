import crypto from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import {
  createSseDsmlGuard,
  DSML_OUTPUT_ERROR_MESSAGE,
  DSML_OUTPUT_ERROR_TYPE,
  jsonErrorBody,
  responseJsonHasRawToolMarkup,
  sseErrorFrame,
} from './dsmlGuard';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { upstreamUrl } from '../shared/modelEndpoint';
import { isOpenCodeGoUrl, resolveOpenCodeGoPath } from '../shared/opencodeGo';
import { isGooseThinkingEffort } from './effortMapping';
import { compactSkillCatalogue, compactSkillsInBody } from './skillCatalogue';
import { SsePerfObserver, appendPerfTelemetry, turnElapsedMono } from './perfTelemetry';
import type { ThinkingEffort } from '../shared/settings';
import { listenOnLoopback } from '../loopbackListen';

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
  /** Maximum silence (no bytes received) before aborting a hung upstream request/stream. Default: 90s. */
  streamIdleTimeoutMs?: number;
  conversationPrompt?: (sessionId: string) => string | undefined;
  isBrowserOnly?: (sessionId: string) => boolean;
  onModelRequest?: (sessionId: string, bytes: number, status?: number) => void;
  /** Returns stable `ses_…` identifier for the requesting Skein session (used only for OpenCode Go). */
  getOpenCodeSessionId?: (sessionId?: string) => string | null;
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

function compactPartsOnce(content: unknown, browserOnly: boolean): { value: unknown; changed: boolean } {
  if (typeof content === 'string') {
    const next = compactSkillCatalogue(content, browserOnly);
    return { value: next, changed: next !== content };
  }
  if (!Array.isArray(content)) return { value: content, changed: false };
  let changed = false;
  const mapped = content.map((part: unknown) => {
    if (!part || typeof part !== 'object') return part;
    const { text } = part as { text?: unknown };
    if (typeof text !== 'string') return part;
    const next = compactSkillCatalogue(text, browserOnly);
    if (next === text) return part;
    changed = true;
    return { ...(part as Record<string, unknown>), text: next };
  });
  return { value: changed ? mapped : content, changed };
}

function compactMsgListOnce(messages: unknown, browserOnly: boolean): { value: unknown; changed: boolean } {
  if (!Array.isArray(messages)) return { value: messages, changed: false };
  let changed = false;
  const out = messages.map((m: unknown) => {
    if (!m || typeof m !== 'object') return m;
    const rec = m as { role?: unknown; content?: unknown };
    if (rec.role !== 'system' && rec.role !== 'developer') return m;
    const r = compactPartsOnce(rec.content, browserOnly);
    if (!r.changed) return m;
    changed = true;
    return { ...(rec as Record<string, unknown>), content: r.value };
  });
  return { value: changed ? out : messages, changed };
}

/**
 * Single-parse, at most single-stringify body preparation: compacts the skills catalogue and sets
 * reasoning_effort without tool stripping. Skips work completely when nothing changes.
 */
export function prepareOpenAiChatBody(
  raw: string,
  opts: { effort?: ThinkingEffort | null; browserOnly?: boolean },
): { body: string; changed: boolean; skillsCompacted: boolean; model: string } {
  const untouched = { body: raw, changed: false, skillsCompacted: false };
  if (!raw) return { ...untouched, model: '' };
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return { ...untouched, model: '' };
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { ...untouched, model: '' };
  const obj = payload as Record<string, unknown>;
  const model = typeof obj.model === 'string' ? obj.model : '';
  const browserOnly = Boolean(opts.browserOnly);
  const next: Record<string, unknown> = { ...obj };
  let skillsCompacted = false;
  if ('messages' in obj) {
    const r = compactMsgListOnce(obj.messages, browserOnly);
    if (r.changed) { next.messages = r.value; skillsCompacted = true; }
  }
  if ('input' in obj) {
    const r = compactMsgListOnce(obj.input, browserOnly);
    if (r.changed) { next.input = r.value; skillsCompacted = true; }
  }
  if ('system' in obj) {
    const r = compactPartsOnce(obj.system, browserOnly);
    if (r.changed) { next.system = r.value; skillsCompacted = true; }
  }
  if ('instructions' in obj) {
    const r = compactPartsOnce(obj.instructions, browserOnly);
    if (r.changed) { next.instructions = r.value; skillsCompacted = true; }
  }
  let effortChanged = false;
  if (opts.effort && isGooseThinkingEffort(opts.effort) && model) {
    const wire = reasoningEffortWireValue(opts.effort);
    if (obj.reasoning_effort !== wire) {
      next.reasoning_effort = wire;
      effortChanged = true;
    }
  }
  const changed = skillsCompacted || effortChanged;
  return { body: changed ? JSON.stringify(next) : raw, changed, skillsCompacted, model };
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

/** S29-K1b: some providers stream HTTP 200 with an SSE error frame instead of a 4xx status (NVIDIA NIM). */
export function isProviderErrorBody(head: string): boolean {
  const s = head.trimStart();
  const payload = s.startsWith('data:') ? s.slice(5).trimStart() : s;
  if (/^event:\s*error/i.test(s)) return true;
  return /^\{\s*"error"\s*:/.test(payload);
}

/** Only Chat Completions bodies understand `reasoning_effort`. */
const CHAT_COMPLETIONS_PATH = /\/chat\/completions\/?$/i;

/** Bodies that carry goose's system prompt. */
const MODEL_REQUEST_PATH = /\/(?:chat\/completions|responses|messages)\/?$/i;

/** Statuses a provider uses to reject a request body; auth, quota and routing errors are not about effort. */
const EFFORT_REJECTION_STATUSES = new Set([400, 422]);

const KEEP_ALIVE_HTTP_AGENT = new http.Agent({
  keepAlive: true,
  keepAliveMsecs: 30_000,
  maxSockets: 16,
  maxFreeSockets: 8,
});

const KEEP_ALIVE_HTTPS_AGENT = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 30_000,
  maxSockets: 16,
  maxFreeSockets: 8,
});

function agentFor(upstream: URL): http.Agent | https.Agent {
  return upstream.protocol === 'https:' ? KEEP_ALIVE_HTTPS_AGENT : KEEP_ALIVE_HTTP_AGENT;
}

function isSseContentType(headers: http.IncomingHttpHeaders): boolean {
  return String(headers['content-type'] ?? '').toLowerCase().includes('text/event-stream');
}

function isJsonContentType(headers: http.IncomingHttpHeaders): boolean {
  return String(headers['content-type'] ?? '').toLowerCase().includes('application/json');
}

/** Streams an upstream body to the client and drops the client connection if upstream breaks midway. */
function pipeUpstream(upRes: http.IncomingMessage, res: http.ServerResponse): void {
  upRes.on('error', () => res.destroy());
  upRes.pipe(res);
}

export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 90_000;
export const UPSTREAM_IDLE_TIMEOUT_TYPE = 'skein_upstream_idle_timeout';

function formatIdleMessage(host: string, idleMs: number, midStream: boolean): string {
  const secs = Math.max(1, Math.round(idleMs / 1000));
  return midStream
    ? `Provider ${host} stopped responding mid-stream (no data for ${secs}s). Please retry.`
    : `Provider ${host} did not respond within ${secs}s (no data received). Please retry.`;
}

function isMeaningfulSseDataPayload(payload: string): boolean {
  const trimmed = payload.trim();
  if (!trimmed) return false;
  if (trimmed === '[DONE]') return true;
  if (trimmed[0] !== '{') return true;
  let obj: unknown;
  try {
    obj = JSON.parse(trimmed);
  } catch {
    return true;
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return true;
  const rec = obj as Record<string, unknown>;
  if (Object.keys(rec).length === 0) return false;
  if (rec.error !== undefined) return true;
  // Anthropic / Responses / generic SSE progress events (ignore ping/keepalive/heartbeat)
  if (typeof rec.type === 'string' && !/^(?:ping|keepalive|heartbeat)$/i.test(rec.type)) return true;
  if (!Array.isArray(rec.choices)) return true;
  for (const choice of rec.choices) {
    if (!choice || typeof choice !== 'object') continue;
    const c = choice as Record<string, unknown>;
    if (c.finish_reason !== null && c.finish_reason !== undefined) return true;
    if (typeof c.text === 'string' && c.text.length > 0) return true;
    const d = c.delta;
    if (d && typeof d === 'object' && !Array.isArray(d)) {
      const delta = d as Record<string, unknown>;
      if (typeof delta.content === 'string' && delta.content.length > 0) return true;
      if (typeof delta.reasoning_content === 'string' && delta.reasoning_content.length > 0) return true;
      if (typeof delta.reasoning === 'string' && delta.reasoning.length > 0) return true;
      if (Array.isArray(delta.tool_calls) && delta.tool_calls.length > 0) return true;
    }
  }
  return false;
}

function attachIdleWatchdog(
  upReq: http.ClientRequest,
  res: http.ServerResponse,
  upstreamHost: string,
  idleTimeoutMs: number,
): { touch: () => void; attachResponse: (upRes: http.IncomingMessage) => void; clear: () => void } {
  let timer: NodeJS.Timeout | undefined;
  let fired = false;
  let cleared = false;
  let activeRes: http.IncomingMessage | null = null;
  let sseLineBuf = '';
  const sseDecoder = new StringDecoder('utf8');

  const clear = (): void => {
    if (cleared) return;
    cleared = true;
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (activeRes) {
      activeRes.removeListener('data', onSseData);
      activeRes.removeListener('data', touch);
      activeRes.removeListener('end', clear);
      activeRes.removeListener('close', clear);
      activeRes.removeListener('error', clear);
    }
    upReq.removeListener('close', onReqClose);
    upReq.removeListener('error', clear);
    res.removeListener('close', clear);
  };

  const onReqClose = (): void => {
    if (!activeRes) clear();
  };

  const onTimeout = (): void => {
    if (fired || cleared) return;
    fired = true;
    clear();
    const sse = activeRes ? isSseContentType(activeRes.headers) : false;
    activeRes?.destroy();
    upReq.destroy();
    if (!res.headersSent) {
      const body = Buffer.from(
        jsonErrorBody(formatIdleMessage(upstreamHost, idleTimeoutMs, false), UPSTREAM_IDLE_TIMEOUT_TYPE),
        'utf8',
      );
      res.writeHead(504, { 'content-type': 'application/json', 'content-length': body.length });
      res.end(body);
    } else if (sse && !res.writableEnded) {
      res.write(sseErrorFrame(formatIdleMessage(upstreamHost, idleTimeoutMs, true), UPSTREAM_IDLE_TIMEOUT_TYPE));
      res.end();
    } else if (!res.writableEnded) {
      res.destroy();
    }
  };

  const touch = (): void => {
    if (fired || cleared) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(onTimeout, idleTimeoutMs);
    timer.unref?.();
  };

  const onSseData = (chunk: Buffer | string): void => {
    sseLineBuf += typeof chunk === 'string' ? chunk : sseDecoder.write(chunk);
    if (sseLineBuf.length > 65_536) {
      sseLineBuf = '';
      return;
    }
    let nl = sseLineBuf.indexOf('\n');
    while (nl !== -1) {
      const line = sseLineBuf.slice(0, nl).replace(/\r$/, '');
      sseLineBuf = sseLineBuf.slice(nl + 1);
      if (line.startsWith('data:') && isMeaningfulSseDataPayload(line.slice(5))) {
        touch();
      }
      nl = sseLineBuf.indexOf('\n');
    }
  };

  const attachResponse = (upRes: http.IncomingMessage): void => {
    activeRes = upRes;
    if (isSseContentType(upRes.headers)) {
      upRes.on('data', onSseData);
    } else {
      upRes.on('data', touch);
    }
    upRes.once('end', clear);
    upRes.once('close', clear);
    upRes.once('error', clear);
    touch();
  };

  upReq.once('close', onReqClose);
  upReq.once('error', clear);
  res.once('close', clear);
  touch();

  return { touch, attachResponse, clear };
}

/**
 * Forwards an upstream Chat Completions response while blocking raw DSML tool-call markup
 * in assistant text output. Never executes leaked text as a command.
 */
function forwardGuardedResponse(
  upReq: http.ClientRequest,
  upRes: http.IncomingMessage,
  res: http.ServerResponse,
  status: number,
  outHeaders: http.OutgoingHttpHeaders,
  prelude: Buffer[],
  enabled: boolean,
  alreadyEnded = false,
  telemetry?: { sessionId: string; reqId: string; attempt: number },
): void {
  if (!enabled || !(status >= 200 && status < 300)) {
    res.writeHead(status, outHeaders);
    for (const b of prelude) res.write(b);
    if (alreadyEnded) res.end();
    else pipeUpstream(upRes, res);
    return;
  }

  if (isSseContentType(upRes.headers)) {
    const guard = createSseDsmlGuard();
    const decoder = new StringDecoder('utf8');
    let stopped = false;
    let outBytes = 0;
    let guardFirstText = false;
    const obs = telemetry && process.env.SKEIN_PERF_TELEMETRY_FILE
      ? new SsePerfObserver((name, data) => {
          const te = turnElapsedMono(telemetry.sessionId);
          appendPerfTelemetry({ kind: `model_sse_${name}`, sessionId: telemetry.sessionId, reqId: telemetry.reqId, attempt: telemetry.attempt, status, ...(te !== null ? { turnElapsedMs: te } : {}), ...data });
        })
      : null;
    res.writeHead(status, outHeaders);
    const emitBlocked = (): void => {
      if (stopped) return;
      stopped = true;
      upReq.destroy();
      upRes.destroy();
      if (!res.writableEnded && !res.destroyed) {
        res.write(sseErrorFrame(DSML_OUTPUT_ERROR_MESSAGE, DSML_OUTPUT_ERROR_TYPE));
        res.end();
      }
    };
    const pushText = (text: string): void => {
      if (stopped || !text) return;
      obs?.push(text);
      const result = guard.push(text);
      for (const chunk of result.chunks) {
        outBytes += chunk.length;
        if (!guardFirstText && chunk.includes('"content":') && !chunk.includes('"content":""')) {
          guardFirstText = true;
          if (telemetry && process.env.SKEIN_PERF_TELEMETRY_FILE) {
            appendPerfTelemetry({ kind: 'model_guard_first_text', sessionId: telemetry.sessionId, reqId: telemetry.reqId, attempt: telemetry.attempt });
          }
        }
        if (!res.writableEnded && !res.destroyed) res.write(chunk);
      }
      if (result.blocked) {
        obs?.finish();
        emitBlocked();
      }
    };
    const finishStream = (): void => {
      if (stopped) return;
      const rem = decoder.end();
      if (rem) pushText(rem);
      obs?.finish();
      if (telemetry && process.env.SKEIN_PERF_TELEMETRY_FILE) {
        appendPerfTelemetry({ kind: 'model_stream_end', sessionId: telemetry.sessionId, reqId: telemetry.reqId, attempt: telemetry.attempt, outBytes });
      }
      if (stopped) return;
      const tail = guard.finish();
      for (const chunk of tail.chunks) {
        if (!res.writableEnded && !res.destroyed) res.write(chunk);
      }
      if (tail.blocked) emitBlocked();
      else if (!res.writableEnded && !res.destroyed) res.end();
    };
    for (const b of prelude) pushText(decoder.write(b));
    if (stopped) return;
    if (alreadyEnded) {
      finishStream();
      return;
    }
    upRes.on('data', (chunk: Buffer) => pushText(decoder.write(chunk)));
    upRes.on('end', finishStream);
    upRes.on('error', () => {
      if (!stopped) res.destroy();
    });
    upRes.on('close', () => {
      if (!stopped && !res.writableEnded) res.destroy();
    });
    return;
  }

  if (isJsonContentType(upRes.headers)) {
    const MAX_JSON_GUARD_BYTES = 32 * 1024 * 1024;
    const parts: Buffer[] = [...prelude];
    let totalBytes = prelude.reduce((s, b) => s + b.length, 0);
    let aborted = false;
    const finishJson = (): void => {
      if (aborted || res.headersSent || res.destroyed || res.writableEnded) return;
      const full = Buffer.concat(parts);
      if (responseJsonHasRawToolMarkup(full.toString('utf8'))) {
        const errBody = Buffer.from(jsonErrorBody(DSML_OUTPUT_ERROR_MESSAGE, DSML_OUTPUT_ERROR_TYPE), 'utf8');
        res.writeHead(502, {
          'content-type': 'application/json',
          'content-length': errBody.length,
        });
        res.end(errBody);
        return;
      }
      const headers = { ...outHeaders, 'content-length': full.length };
      delete headers['content-encoding'];
      res.writeHead(status, headers);
      res.end(full);
    };
    if (alreadyEnded) {
      finishJson();
      return;
    }
    upRes.on('data', (chunk: Buffer) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_JSON_GUARD_BYTES) {
        aborted = true;
        upReq.destroy();
        upRes.destroy();
        if (!res.headersSent && !res.destroyed && !res.writableEnded) {
          const errBody = Buffer.from(jsonErrorBody('Upstream JSON response exceeded 32 MB limit.', 'skein_proxy_error'), 'utf8');
          res.writeHead(502, { 'content-type': 'application/json', 'content-length': errBody.length });
          res.end(errBody);
        }
        return;
      }
      parts.push(chunk);
    });
    upRes.on('end', finishJson);
    upRes.on('error', () => {
      if (!res.headersSent && !res.destroyed) res.destroy();
    });
    upRes.on('close', () => {
      if (!res.writableEnded && !res.destroyed) res.destroy();
    });
    return;
  }

  res.writeHead(status, outHeaders);
  for (const b of prelude) res.write(b);
  if (alreadyEnded) res.end();
  else pipeUpstream(upRes, res);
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
  private readonly streamIdleTimeoutMs: number;
  private readonly getOpenCodeSessionId?: ModelProxyOptions['getOpenCodeSessionId'];
  private readonly allowLoopbackOpenCodeGo: boolean;
  private readonly resolveEffort?: ModelProxyOptions['resolveEffort'];
  /** S29-K1b: providers that rejected the chosen effort value (cache key `provider|model|wire`). */
  private readonly effortFallbacks = new Map<string, 'high' | 'none'>();
  private readonly token = crypto.randomBytes(24).toString('hex');
  private server: http.Server | undefined;
  private port = 0;
  private starting: Promise<number> | undefined;

  private readonly onModelRequest?: ModelProxyOptions['onModelRequest'];

  private readonly isBrowserOnly?: ModelProxyOptions['isBrowserOnly'];

  constructor(options: ModelProxyOptions) {
    this.isBrowserOnly = options.isBrowserOnly;
    this.onModelRequest = options.onModelRequest;
    this.resolve = options.resolve;
    this.upstreamTimeoutMs = options.upstreamTimeoutMs ?? 10 * 60_000;
    this.streamIdleTimeoutMs = options.streamIdleTimeoutMs ?? DEFAULT_STREAM_IDLE_TIMEOUT_MS;
    this.getOpenCodeSessionId = options.getOpenCodeSessionId;
    this.allowLoopbackOpenCodeGo = Boolean(options.allowLoopbackOpenCodeGo);
    this.resolveEffort = options.resolveEffort;
  }

  public start(): Promise<number> {
    if (!this.starting) {
      this.starting = new Promise<number>((resolve, reject) => {
        const server = http.createServer((req, res) => this.handle(req, res));
        server.on('error', reject);
        listenOnLoopback(server, () => {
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
    let providerId: string;
    try {
      providerId = decodeURIComponent(rest.slice(0, slash));
    } catch {
      this.fail(res, 404, 'Not found');
      return;
    }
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
    if (CHAT_COMPLETIONS_PATH.test(upstream.pathname)) {
      delete headers['accept-encoding'];
    }
    if (!target.noAuth && target.apiKey) {
      if (target.protocol === 'anthropic') {
        headers['x-api-key'] = target.apiKey;
        if (!headers['anthropic-version']) headers['anthropic-version'] = '2023-06-01';
      } else {
        headers.authorization = `Bearer ${target.apiKey}`;
      }
    }
    const rawSessionId = req.headers['agent-session-id'];
    const sessionId = Array.isArray(rawSessionId) ? rawSessionId[0] : rawSessionId;
    if (isOpenCodeGoUrl(upstream, { allowLoopbackE2E: this.allowLoopbackOpenCodeGo })) {
      const ocSession = this.getOpenCodeSessionId?.(sessionId)?.trim();
      headers['x-opencode-session'] =
        ocSession && ocSession.startsWith('ses_')
          ? ocSession
          : sessionId
            ? `ses_${crypto.createHash('sha256').update(`skein:${sessionId}`).digest('hex').slice(0, 24)}`
            : `ses_${crypto.randomBytes(12).toString('hex')}`;
    }

    const transport = upstream.protocol === 'https:' ? https : http;
    const proxyReqId = crypto.randomBytes(8).toString('hex');
    const proxyReqMono = performance.now();
    let dispatchNo = 0;
    const telemetryEnabled = Boolean(process.env.SKEIN_PERF_TELEMETRY_FILE);
    let upstreamReq: http.ClientRequest | null = null;
    const sendUpstream = (body?: string | Buffer): void => {
      const sendHeaders: http.OutgoingHttpHeaders = { ...headers };
      if (body !== undefined) {
        const buf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
        sendHeaders['content-length'] = buf.length;
        let retriedStaleSocket = false;
        const dispatch = (): void => {
          let watchdog: ReturnType<typeof attachIdleWatchdog> | undefined;
          dispatchNo += 1;
          const thisDispatch = dispatchNo;
          const upReq = transport.request(
            upstream,
            { method: req.method, headers: sendHeaders, timeout: this.upstreamTimeoutMs, agent: agentFor(upstream) },
            (upRes) => {
              if (telemetryEnabled && isModelRequest) {
                appendPerfTelemetry({ kind: 'model_headers', sessionId: sessionId || '', reqId: proxyReqId, attempt: thisDispatch, status: upRes.statusCode ?? 502, sinceReqInMs: Math.round((performance.now() - proxyReqMono) * 100) / 100 });
              }
              watchdog?.attachResponse(upRes);
              const outHeaders: http.OutgoingHttpHeaders = {};
              for (const [k, v] of Object.entries(upRes.headers)) {
                if (v !== undefined && !['connection', 'keep-alive', 'transfer-encoding'].includes(k.toLowerCase())) {
                  outHeaders[k] = v;
                }
              }
              forwardGuardedResponse(
                upReq,
                upRes,
                res,
                upRes.statusCode ?? 502,
                outHeaders,
                [],
                CHAT_COMPLETIONS_PATH.test(upstream.pathname),
                false,
                { sessionId: sessionId || '', reqId: proxyReqId, attempt: thisDispatch },
              );
            },
          );
          watchdog = attachIdleWatchdog(upReq, res, upstream.host, this.streamIdleTimeoutMs);
          upstreamReq = upReq;
          upReq.on('timeout', () => upReq.destroy(new Error('upstream timeout')));
          upReq.on('error', (err) => {
            watchdog?.clear();
            if (!retriedStaleSocket && upReq.reusedSocket && !res.headersSent && !res.writableEnded) {
              retriedStaleSocket = true;
              dispatch();
              return;
            }
            if (!res.headersSent) this.fail(res, 502, `Could not reach ${upstream.host}: ${err.message}`);
            else res.destroy();
          });
          observeRequest(upReq, buf.length, { dispatchNo: thisDispatch });
          upReq.end(buf);
        };
        dispatch();
        return;
      }
      const upReq = transport.request(
        upstream,
        { method: req.method, headers: sendHeaders, timeout: this.upstreamTimeoutMs, agent: agentFor(upstream) },
        (upRes) => {
          const outHeaders: http.OutgoingHttpHeaders = {};
          for (const [k, v] of Object.entries(upRes.headers)) {
            if (v !== undefined && !['connection', 'keep-alive', 'transfer-encoding'].includes(k.toLowerCase())) {
              outHeaders[k] = v;
            }
          }
          res.writeHead(upRes.statusCode ?? 502, outHeaders);
          pipeUpstream(upRes, res);
        },
      );
      upstreamReq = upReq;
      this.attachUpstreamErrors(upReq, res, upstream);
      req.pipe(upReq);
    };
    res.on('close', () => {
      if (!res.writableFinished) upstreamReq?.destroy();
    });

    const isModelRequest =
      req.method === 'POST' &&
      MODEL_REQUEST_PATH.test(upstream.pathname) &&
      String(req.headers['content-type'] || '').toLowerCase().includes('json');
    const observeRequest = (request: http.ClientRequest, bytes: number, extra?: Record<string, unknown>): void => {
      if (telemetryEnabled && isModelRequest) {
        const te = sessionId ? turnElapsedMono(sessionId) : null;
        appendPerfTelemetry({ kind: 'model_dispatch', sessionId: sessionId || '', reqId: proxyReqId, bodyBytes: bytes, sinceReqInMs: Math.round((performance.now() - proxyReqMono) * 100) / 100, ...(te !== null ? { turnElapsedMs: te } : {}), ...extra });
      }
      if (!sessionId || !this.onModelRequest) return;
      this.onModelRequest(sessionId, bytes);
      request.once('response', (response) => this.onModelRequest?.(sessionId, bytes, response.statusCode));
    };
    const canPatchEffort =
      Boolean(this.resolveEffort) &&
      isModelRequest &&
      typeof sessionId === 'string' &&
      sessionId.trim().length > 0 &&
      CHAT_COMPLETIONS_PATH.test(upstream.pathname);
    if (!isModelRequest) {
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
      const received = Buffer.concat(chunks);
      const original = received.toString('utf8');
      const browserOnly = Boolean(sessionId && this.isBrowserOnly?.(sessionId));
      const effort = canPatchEffort
        ? resolveEffortForBody(original, this.resolveEffort, providerId, sessionId.trim())
        : null;
      const prepared = prepareOpenAiChatBody(original, { effort: canPatchEffort ? effort : null, browserOnly });
      if (telemetryEnabled) {
        let toolsCount = 0;
        let systemPromptChars = 0;
        try {
          const parsedBody = JSON.parse(original) as { tools?: unknown; messages?: unknown };
          toolsCount = Array.isArray(parsedBody.tools) ? parsedBody.tools.length : 0;
          if (Array.isArray(parsedBody.messages)) {
            for (const m of parsedBody.messages) {
              if (m && typeof m === 'object') {
                const rec = m as { role?: unknown; content?: unknown };
                if (rec.role === 'system' || rec.role === 'developer') {
                  if (typeof rec.content === 'string') systemPromptChars += rec.content.length;
                  else if (Array.isArray(rec.content)) {
                    for (const part of rec.content) {
                      if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
                        systemPromptChars += ((part as { text: string }).text).length;
                      }
                    }
                  }
                }
              }
            }
          }
        } catch { /* malformed request JSON: keep zeroed counters */ }
        appendPerfTelemetry({
          kind: 'model_req_in',
          sessionId: sessionId || '',
          reqId: proxyReqId,
          providerId,
          model: prepared.model,
          toolsCount,
          systemPromptChars,
          ...(turnElapsedMono(sessionId || '') !== null ? { turnElapsedMs: turnElapsedMono(sessionId || '') } : {}),
          rawBodyBytes: received.length,
          outCandidateBytes: Buffer.byteLength(prepared.body, 'utf8'),
          compaction: prepared.skillsCompacted ? 'skills' : 'none',
          toolsStripped: false,
        });
      }
      if (!canPatchEffort || !effort) {
        sendUpstream(prepared.changed ? prepared.body : received);
        return;
      }
      const wire = reasoningEffortWireValue(effort);
      const effortCacheKey = `${providerId}|${prepared.model}|${wire}`;
      const remembered = this.effortFallbacks.get(effortCacheKey);
      const skillsOnly = (): string => compactSkillsInBody(original, browserOnly) ?? original;
      interface EffortCandidate { kind: 'chosen' | 'high' | 'none'; cachedBody?: string }
      const makeCandidateBody = (c: EffortCandidate): string => {
        if (c.cachedBody !== undefined) return c.cachedBody;
        if (c.kind === 'chosen') c.cachedBody = prepared.body;
        else if (c.kind === 'high') c.cachedBody = applyEffortToChatBody(prepared.body, 'high') ?? prepared.body;
        else c.cachedBody = skillsOnly();
        return c.cachedBody;
      };
      let candidates: EffortCandidate[];
      if (wire === 'max') {
        // 'max' must never silently fall back to a missing reasoning_effort (provider default).
        candidates = remembered === 'high' ? [{ kind: 'high' }, { kind: 'chosen' }] : [{ kind: 'chosen' }, { kind: 'high' }];
      } else if (remembered === 'none') {
        candidates = [{ kind: 'none' }];
      } else if (remembered === 'high' && wire !== 'high') {
        candidates = [{ kind: 'high' }, { kind: 'none' }];
      } else {
        candidates = wire !== 'high'
          ? [{ kind: 'chosen' }, { kind: 'high' }, { kind: 'none' }]
          : [{ kind: 'chosen' }, { kind: 'none' }];
      }
      if (this.effortFallbacks.size > 500) this.effortFallbacks.clear();

      const passThrough = (
        upReqRef: http.ClientRequest,
        upRes: http.IncomingMessage,
        status: number,
        prelude: Buffer[],
        alreadyEnded = false,
      ): void => {
        const outHeaders: http.OutgoingHttpHeaders = {};
        for (const [k, v] of Object.entries(upRes.headers)) {
          if (v !== undefined && !['connection', 'keep-alive', 'transfer-encoding'].includes(k.toLowerCase())) {
            outHeaders[k] = v;
          }
        }
        forwardGuardedResponse(upReqRef, upRes, res, status, outHeaders, prelude, true, alreadyEnded, {
          sessionId: sessionId || '',
          reqId: proxyReqId,
          attempt: dispatchNo,
        });
      };

      let attempt = 0;
      let retriedStaleSocket = false;
      const sendAttempt = (): void => {
        const cand = candidates[attempt];
        const buf = Buffer.from(makeCandidateBody(cand), 'utf8');
        const sendHeaders: http.OutgoingHttpHeaders = { ...headers, 'content-length': buf.length };
        const seq = attempt;
        dispatchNo += 1;
        const thisDispatch = dispatchNo;
        if (telemetryEnabled) {
          const eff: string | null = cand.kind === 'chosen' ? wire : cand.kind === 'high' ? 'high' : null;
          appendPerfTelemetry({ kind: 'model_effort_candidate', sessionId: sessionId || '', reqId: proxyReqId, dispatchNo: thisDispatch, candidate: cand.kind, reasoningEffort: eff });
        }
        const advance = (): void => {
          attempt += 1;
          sendAttempt();
        };
        const succeed = (): void => {
          if (!effortCacheKey) return;
          if (cand.kind === 'high') this.effortFallbacks.set(effortCacheKey, 'high');
          else if (cand.kind === 'none') this.effortFallbacks.set(effortCacheKey, 'none');
          else if (this.effortFallbacks.get(effortCacheKey) === 'high') this.effortFallbacks.delete(effortCacheKey);
        };
        let watchdog: ReturnType<typeof attachIdleWatchdog> | undefined;
        const upReq = transport.request(
          upstream,
          { method: req.method, headers: sendHeaders, timeout: this.upstreamTimeoutMs, agent: agentFor(upstream) },
          (upRes) => {
            if (telemetryEnabled) {
              const te = sessionId ? turnElapsedMono(sessionId) : null;
              appendPerfTelemetry({ kind: 'model_headers', sessionId: sessionId || '', reqId: proxyReqId, attempt: thisDispatch, candidate: cand.kind, status: upRes.statusCode ?? 502, sinceReqInMs: Math.round((performance.now() - proxyReqMono) * 100) / 100, ...(te !== null ? { turnElapsedMs: te } : {}) });
            }
            watchdog?.attachResponse(upRes);
            const status = upRes.statusCode ?? 502;
            if (seq !== attempt) {
              watchdog?.clear();
              upRes.resume();
              return;
            }
            const hasNext = attempt < candidates.length - 1;
            if (hasNext && EFFORT_REJECTION_STATUSES.has(status) && !res.headersSent) {
              watchdog?.clear();
              upRes.resume();
              advance();
              return;
            }
            if (!effortCacheKey || !(status >= 200 && status < 300) || res.headersSent) {
              passThrough(upReq, upRes, status, []);
              return;
            }
            // Peek at the start of a 2xx stream before committing it to the client.
            const seen: Buffer[] = [];
            let decided = false;
            const onData = (chunk: Buffer): void => {
              if (decided) return;
              seen.push(chunk);
              const head = Buffer.concat(seen).toString('utf8').slice(0, 1024).trimStart();
              if (isProviderErrorBody(head)) {
                decided = true;
                upRes.removeListener('data', onData);
                if (hasNext) {
                  watchdog?.clear();
                  upRes.resume();
                  advance();
                } else passThrough(upReq, upRes, status, seen);
                return;
              }
              if (head.length >= 64 || (head.startsWith('data:') && head.includes('\n'))) {
                decided = true;
                upRes.removeListener('data', onData);
                succeed();
                passThrough(upReq, upRes, status, seen);
              }
            };
            upRes.on('data', onData);
            upRes.on('end', () => {
              if (decided) return;
              decided = true;
              const head = Buffer.concat(seen).toString('utf8').slice(0, 1024).trimStart();
              const failed = isProviderErrorBody(head);
              if (failed && hasNext) {
                watchdog?.clear();
                advance();
              } else {
                if (!failed) succeed();
                passThrough(upReq, upRes, status, seen, true);
              }
            });
            upRes.on('error', () => {
              watchdog?.clear();
              if (!res.headersSent) res.destroy();
            });
          },
        );
        watchdog = attachIdleWatchdog(upReq, res, upstream.host, this.streamIdleTimeoutMs);
        upstreamReq = upReq;
        upReq.on('timeout', () => upReq.destroy(new Error('upstream timeout')));
        upReq.on('error', (err) => {
          watchdog?.clear();
          if (seq !== attempt) return;
          if (!retriedStaleSocket && upReq.reusedSocket && !res.headersSent && !res.writableEnded) {
            retriedStaleSocket = true;
            sendAttempt();
            return;
          }
          if (!res.headersSent) this.fail(res, 502, `Could not reach ${upstream.host}: ${err.message}`);
          else res.destroy();
        });
        observeRequest(upReq, buf.length, { dispatchNo: thisDispatch, candidate: cand.kind });
        upReq.end(buf);
      };
      sendAttempt();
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
