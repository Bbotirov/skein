/**
 * S22b Block E: Sandboxed postMessage bridge protocol between MCP App iframes
 * (sandbox="allow-scripts", no allow-same-origin) and the Skein host.
 */

export const MCP_APP_BRIDGE_CHANNEL = 'skein-mcp-app' as const;
export const MCP_APP_BRIDGE_VERSION = 1 as const;
export const MCP_APP_MAX_MESSAGE_BYTES = 256 * 1024;
export const MCP_APP_MAX_STATE_BYTES = 128 * 1024;
export const MCP_APP_DEFAULT_TIMEOUT_MS = 15_000;
export const MCP_APP_MIN_TIMEOUT_MS = 500;
export const MCP_APP_MAX_TIMEOUT_MS = 30_000;
export const MCP_APP_MAX_CONCURRENT = 8;

export type McpAppErrorCode =
  | 'INVALID_MESSAGE'
  | 'UNAUTHORIZED_TOOL'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'EXECUTION_ERROR';

export type McpAppMethod = 'tools/call' | 'state/save' | 'state/load';
export type McpAppNotifyMethod = 'ui/resize';

export interface McpAppRequestEnvelope {
  channel: typeof MCP_APP_BRIDGE_CHANNEL;
  version: typeof MCP_APP_BRIDGE_VERSION;
  kind: 'request';
  id: string;
  method: McpAppMethod;
  params?: Record<string, unknown>;
  timeoutMs?: number;
}

export interface McpAppNotifyEnvelope {
  channel: typeof MCP_APP_BRIDGE_CHANNEL;
  version: typeof MCP_APP_BRIDGE_VERSION;
  kind: 'notify';
  method: McpAppNotifyMethod;
  params?: Record<string, unknown>;
}

export interface McpAppResponseEnvelope {
  channel: typeof MCP_APP_BRIDGE_CHANNEL;
  version: typeof MCP_APP_BRIDGE_VERSION;
  kind: 'response';
  id: string;
  ok: boolean;
  result?: unknown;
  error?: { code: McpAppErrorCode; message: string };
}

export type McpAppIncomingMessage = McpAppRequestEnvelope | McpAppNotifyEnvelope;

export function measureJsonBytes(value: unknown): number {
  try {
    const json = JSON.stringify(value ?? null);
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(json).byteLength;
    }
    return Buffer.byteLength(json, 'utf8');
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

export function clampTimeout(timeoutMs?: unknown): number {
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs)) {
    return MCP_APP_DEFAULT_TIMEOUT_MS;
  }
  return Math.max(MCP_APP_MIN_TIMEOUT_MS, Math.min(MCP_APP_MAX_TIMEOUT_MS, Math.round(timeoutMs)));
}

export function isToolAllowed(toolName: string, allowlist: readonly string[]): boolean {
  const clean = toolName.trim();
  if (!clean) return false;
  return allowlist.includes(clean);
}

export function validateBridgeMessage(
  raw: unknown,
  maxBytes = MCP_APP_MAX_MESSAGE_BYTES,
): { ok: true; message: McpAppIncomingMessage } | { ok: false; id?: string; code: McpAppErrorCode; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, code: 'INVALID_MESSAGE', error: 'Message must be an object.' };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.channel !== MCP_APP_BRIDGE_CHANNEL || obj.version !== MCP_APP_BRIDGE_VERSION) {
    return { ok: false, code: 'INVALID_MESSAGE', error: 'Invalid bridge channel or version.' };
  }

  const rawId = typeof obj.id === 'string' && obj.id.trim() && obj.id.length <= 128 ? obj.id : undefined;
  if (measureJsonBytes(raw) > maxBytes) {
    return {
      ok: false,
      id: rawId,
      code: 'PAYLOAD_TOO_LARGE',
      error: `Bridge message exceeds ${maxBytes} bytes.`,
    };
  }

  if (obj.kind === 'notify') {
    if (obj.method !== 'ui/resize') {
      return { ok: false, code: 'INVALID_MESSAGE', error: `Unsupported notification method: ${String(obj.method)}` };
    }
    if (obj.params !== undefined && (typeof obj.params !== 'object' || obj.params === null || Array.isArray(obj.params))) {
      return { ok: false, code: 'INVALID_MESSAGE', error: 'Notification params must be an object.' };
    }
    return {
      ok: true,
      message: {
        channel: MCP_APP_BRIDGE_CHANNEL,
        version: MCP_APP_BRIDGE_VERSION,
        kind: 'notify',
        method: 'ui/resize',
        params: (obj.params as Record<string, unknown> | undefined) ?? {},
      },
    };
  }

  if (obj.kind === 'request') {
    if (!rawId) {
      return { ok: false, code: 'INVALID_MESSAGE', error: 'Request requires a non-empty string id.' };
    }
    if (obj.method !== 'tools/call' && obj.method !== 'state/save' && obj.method !== 'state/load') {
      return { ok: false, id: rawId, code: 'INVALID_MESSAGE', error: `Unsupported method: ${String(obj.method)}` };
    }
    if (obj.params !== undefined && (typeof obj.params !== 'object' || obj.params === null || Array.isArray(obj.params))) {
      return { ok: false, id: rawId, code: 'INVALID_MESSAGE', error: 'Request params must be an object.' };
    }
    return {
      ok: true,
      message: {
        channel: MCP_APP_BRIDGE_CHANNEL,
        version: MCP_APP_BRIDGE_VERSION,
        kind: 'request',
        id: rawId,
        method: obj.method,
        params: (obj.params as Record<string, unknown> | undefined) ?? {},
        ...(typeof obj.timeoutMs === 'number' ? { timeoutMs: obj.timeoutMs } : {}),
      },
    };
  }

  return { ok: false, id: rawId, code: 'INVALID_MESSAGE', error: `Unknown message kind: ${String(obj.kind)}` };
}

export interface BridgeDispatcherOptions {
  allowlist: readonly string[];
  maxBytes?: number;
  maxStateBytes?: number;
  maxConcurrent?: number;
  defaultTimeoutMs?: number;
  invokeTool?: (toolName: string, args: Record<string, unknown>, timeoutMs: number) => Promise<unknown>;
  saveState?: (state: unknown) => Promise<unknown>;
  loadState?: () => Promise<unknown>;
  onResize?: (height: number) => void;
}

function makeErrorResponse(id: string, code: McpAppErrorCode, message: string): McpAppResponseEnvelope {
  return {
    channel: MCP_APP_BRIDGE_CHANNEL,
    version: MCP_APP_BRIDGE_VERSION,
    kind: 'response',
    id,
    ok: false,
    error: { code, message },
  };
}

function makeOkResponse(id: string, result: unknown): McpAppResponseEnvelope {
  return {
    channel: MCP_APP_BRIDGE_CHANNEL,
    version: MCP_APP_BRIDGE_VERSION,
    kind: 'response',
    id,
    ok: true,
    result,
  };
}

export function createBridgeDispatcher(opts: BridgeDispatcherOptions) {
  const maxBytes = opts.maxBytes ?? MCP_APP_MAX_MESSAGE_BYTES;
  const maxStateBytes = opts.maxStateBytes ?? MCP_APP_MAX_STATE_BYTES;
  const maxConcurrent = opts.maxConcurrent ?? MCP_APP_MAX_CONCURRENT;
  let inflight = 0;

  async function dispatch(raw: unknown): Promise<McpAppResponseEnvelope | null> {
    const validated = validateBridgeMessage(raw, maxBytes);
    if (!validated.ok) {
      return validated.id ? makeErrorResponse(validated.id, validated.code, validated.error) : null;
    }
    const msg = validated.message;
    if (msg.kind === 'notify') {
      if (msg.method === 'ui/resize') {
        const h = Number(msg.params?.height);
        if (Number.isFinite(h) && h > 0) opts.onResize?.(h);
      }
      return null;
    }

    if (inflight >= maxConcurrent) {
      return makeErrorResponse(msg.id, 'RATE_LIMITED', `Too many concurrent bridge requests (max ${maxConcurrent}).`);
    }

    inflight += 1;
    const timeoutMs = clampTimeout(msg.timeoutMs ?? opts.defaultTimeoutMs);
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      const work = async (): Promise<unknown> => {
        if (msg.method === 'tools/call') {
          const toolName = typeof msg.params?.name === 'string' ? msg.params.name.trim() : '';
          if (!toolName) {
            throw Object.assign(new Error('Missing tool name.'), { code: 'INVALID_MESSAGE' as const });
          }
          if (!isToolAllowed(toolName, opts.allowlist)) {
            throw Object.assign(new Error(`Tool "${toolName}" is not allowlisted.`), {
              code: 'UNAUTHORIZED_TOOL' as const,
            });
          }
          if (!opts.invokeTool) {
            throw Object.assign(new Error('Tool invocation is unavailable in this view.'), {
              code: 'EXECUTION_ERROR' as const,
            });
          }
          const rawArgs = msg.params?.arguments;
          const args =
            rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
              ? (rawArgs as Record<string, unknown>)
              : {};
          return opts.invokeTool(toolName, args, timeoutMs);
        }

        if (msg.method === 'state/save') {
          if (!opts.saveState) {
            throw Object.assign(new Error('State persistence is unavailable in this view.'), {
              code: 'EXECUTION_ERROR' as const,
            });
          }
          const state = msg.params?.state;
          if (measureJsonBytes(state) > maxStateBytes) {
            throw Object.assign(new Error(`State exceeds ${maxStateBytes} bytes.`), {
              code: 'PAYLOAD_TOO_LARGE' as const,
            });
          }
          return opts.saveState(state);
        }

        if (!opts.loadState) {
          throw Object.assign(new Error('State loading is unavailable in this view.'), {
            code: 'EXECUTION_ERROR' as const,
          });
        }
        return opts.loadState();
      };

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(Object.assign(new Error(`Request timed out after ${timeoutMs} ms.`), { code: 'TIMEOUT' as const }));
        }, timeoutMs);
      });

      const result = await Promise.race([work(), timeoutPromise]);
      const resEnvelope = makeOkResponse(msg.id, result);
      if (measureJsonBytes(resEnvelope) > maxBytes) {
        return makeErrorResponse(msg.id, 'PAYLOAD_TOO_LARGE', `Response exceeds ${maxBytes} bytes.`);
      }
      return resEnvelope;
    } catch (err) {
      const code = (err as { code?: McpAppErrorCode } | null)?.code ?? 'EXECUTION_ERROR';
      const message = err instanceof Error ? err.message : String(err);
      return makeErrorResponse(msg.id, code, message);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      inflight = Math.max(0, inflight - 1);
    }
  }

  return {
    dispatch,
    getInflightCount: () => inflight,
  };
}

/**
 * Vanilla JS snippet injected into sandboxed MCP App srcdoc iframes.
 * Uses only postMessage to window.parent (never accesses Node or parent DOM).
 */
export function buildBridgeBootstrapScript(): string {
  return `<script>
(function () {
  var CHANNEL = '${MCP_APP_BRIDGE_CHANNEL}';
  var VERSION = ${MCP_APP_BRIDGE_VERSION};
  var pending = Object.create(null);
  var seq = 0;

  window.addEventListener('message', function (ev) {
    if (ev.source !== window.parent) return;
    var msg = ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.channel !== CHANNEL || msg.version !== VERSION || msg.kind !== 'response') return;
    var entry = pending[msg.id];
    if (!entry) return;
    delete pending[msg.id];
    clearTimeout(entry.timer);
    if (msg.ok) entry.resolve(msg.result);
    else {
      var err = new Error((msg.error && msg.error.message) || 'Bridge request failed');
      err.code = (msg.error && msg.error.code) || 'EXECUTION_ERROR';
      entry.reject(err);
    }
  });

  function sendRequest(method, params, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var id = 'req-' + (++seq) + '-' + Date.now();
      var wait = typeof timeoutMs === 'number' && isFinite(timeoutMs) ? timeoutMs : ${MCP_APP_DEFAULT_TIMEOUT_MS};
      var timer = setTimeout(function () {
        if (!pending[id]) return;
        delete pending[id];
        var err = new Error('Bridge request timed out');
        err.code = 'TIMEOUT';
        reject(err);
      }, Math.min(${MCP_APP_MAX_TIMEOUT_MS}, Math.max(${MCP_APP_MIN_TIMEOUT_MS}, wait)) + 500);
      pending[id] = { resolve: resolve, reject: reject, timer: timer };
      window.parent.postMessage({
        channel: CHANNEL,
        version: VERSION,
        kind: 'request',
        id: id,
        method: method,
        params: params || {},
        timeoutMs: wait
      }, '*');
    });
  }

  window.skeinApp = Object.freeze({
    callTool: function (name, args, timeoutMs) {
      return sendRequest('tools/call', { name: name, arguments: args || {} }, timeoutMs);
    },
    saveState: function (state) {
      return sendRequest('state/save', { state: state });
    },
    loadState: function () {
      return sendRequest('state/load', {});
    },
    resize: function (height) {
      window.parent.postMessage({
        channel: CHANNEL,
        version: VERSION,
        kind: 'notify',
        method: 'ui/resize',
        params: { height: Number(height) || 0 }
      }, '*');
    }
  });
})();
</script>`;
}
