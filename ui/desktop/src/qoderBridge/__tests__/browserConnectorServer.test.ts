// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BROWSER_CONNECTOR_EXTENSION_ID,
  BROWSER_CONNECTOR_PROTOCOL_VERSION,
} from '../../shared/browserConnector';
import type { StreamEvent } from '../../shared/chat';
import { BrowserConnectorServer, type BrowserConnectorChatRequest } from '../browserConnectorServer';

const ORIGIN = `chrome-extension://${BROWSER_CONNECTOR_EXTENSION_ID}`;

class RawWs {
  public messages: Array<Record<string, unknown>> = [];
  private socket: import('node:net').Socket | null = null;
  private buffer = Buffer.alloc(0);
  private waiters: Array<(m: Record<string, unknown>) => boolean> = [];
  public closed = false;

  public send(obj: Record<string, unknown>): void {
    const payload = Buffer.from(JSON.stringify(obj), 'utf8');
    const mask = crypto.randomBytes(4);
    let header: Buffer;
    if (payload.length < 126) {
      header = Buffer.alloc(2 + 4);
      header[0] = 0x81;
      header[1] = 0x80 | payload.length;
      mask.copy(header, 2);
    } else {
      header = Buffer.alloc(4 + 4);
      header[0] = 0x81;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(payload.length, 2);
      mask.copy(header, 4);
    }
    const masked = Buffer.alloc(payload.length);
    for (let i = 0; i < payload.length; i += 1) masked[i] = payload[i] ^ mask[i % 4];
    this.socket?.write(Buffer.concat([header, masked]));
  }

  public attach(socket: import('node:net').Socket): void {
    this.socket = socket;
    socket.on('data', (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      while (this.buffer.length >= 2) {
        const opcode = this.buffer[0] & 0x0f;
        let len = this.buffer[1] & 0x7f;
        let off = 2;
        if (len === 126) {
          if (this.buffer.length < 4) return;
          len = this.buffer.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (this.buffer.length < 10) return;
          len = Number(this.buffer.readBigUInt64BE(2));
          off = 10;
        }
        if (this.buffer.length < off + len) return;
        const payload = this.buffer.subarray(off, off + len);
        this.buffer = this.buffer.subarray(off + len);
        if (opcode === 0x8) {
          this.closed = true;
          continue;
        }
        if (opcode !== 0x1) continue;
        const msg = JSON.parse(payload.toString('utf8')) as Record<string, unknown>;
        this.messages.push(msg);
        for (const waiter of [...this.waiters]) {
          if (waiter(msg)) this.waiters.splice(this.waiters.indexOf(waiter), 1);
        }
      }
    });
    socket.on('close', () => {
      this.closed = true;
    });
  }

  public waitFor(predicate: (m: Record<string, unknown>) => boolean, label: string, timeoutMs = 4000, from = 0): Promise<Record<string, unknown>> {
    const existing = this.messages.slice(from).find(predicate);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${label}; got ${JSON.stringify(this.messages)}`)), timeoutMs);
      const waiter = (m: Record<string, unknown>) => {
        if (!predicate(m)) return false;
        clearTimeout(timer);
        resolve(m);
        return true;
      };
      this.waiters.push(waiter);
    });
  }

  public close(): void {
    this.socket?.destroy();
  }
}

function wsConnect(port: number, pathname: string, origin: string): Promise<RawWs> {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: pathname,
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': key,
        'Sec-WebSocket-Version': '13',
        Origin: origin,
      },
    });
    req.on('upgrade', (_res, socket) => {
      const ws = new RawWs();
      ws.attach(socket);
      resolve(ws);
    });
    req.on('response', (res) => reject(new Error(`upgrade refused: HTTP ${res.statusCode}`)));
    req.on('error', reject);
    req.end();
  });
}

function post(port: number, pathname: string, body: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body), 'utf8');
    const req = http.request(
      { host: '127.0.0.1', port, path: pathname, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': data.length, ...headers } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') }));
      },
    );
    req.on('error', reject);
    req.end(data);
  });
}

interface Harness {
  server: BrowserConnectorServer;
  port: number;
  dir: string;
  emitted: Array<{ sessionId: string; event: StreamEvent }>;
  toolToken: string;
  enabled: { value: boolean };
  turns: BrowserConnectorChatRequest[];
  stops: string[];
  /** Set to hold back the creation of the next session. */
  gate: { wait?: Promise<void> };
}

async function createHarness(): Promise<Harness> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-conn-server-'));
  const emitted: Array<{ sessionId: string; event: StreamEvent }> = [];
  const enabled = { value: true };
  const turns: BrowserConnectorChatRequest[] = [];
  const stops: string[] = [];
  const gate: Harness['gate'] = {};
  let server!: BrowserConnectorServer;
  server = new BrowserConnectorServer({
    dataDir: dir,
    extensionId: BROWSER_CONNECTOR_EXTENSION_ID,
    getEnabled: () => enabled.value,
    getModels: () => [{ id: 'm1', label: 'Model One', provider: 'local', isDefault: true }],
    getAppInfo: () => ({ name: 'Skein', version: '1.0.0' }),
    startCompanionTurn: async (req: BrowserConnectorChatRequest) => {
      turns.push(req);
      await gate.wait;
      const sessionId = `sess-${req.requestId}`;
      const emit = (event: StreamEvent, delay: number) =>
        setTimeout(() => {
          emitted.push({ sessionId, event });
          server.onStreamEvent(event);
        }, delay);
      emit({ type: 'run_start', sessionId, runId: 'r1', messageId: 'm1' }, 10);
      emit({ type: 'text_delta', sessionId, runId: 'r1', messageId: 'm1', delta: 'Hello ' }, 20);
      emit({ type: 'text_delta', sessionId, runId: 'r1', messageId: 'm1', delta: 'browser' }, 30);
      emit({ type: 'done', sessionId, runId: 'r1', messageId: 'm1' }, 40);
      return { sessionId };
    },
    stopCompanionTurn: async (requestId) => {
      stops.push(requestId);
    },
    searchWeb: async (query) => ({
      engine: 'mock',
      items: [{ title: `Result for ${query}`, url: 'https://example.com/r', snippet: 'snippet' }],
    }),
  });
  const port = await server.ensureStarted();
  const tokenFile = JSON.parse(fs.readFileSync(path.join(dir, 'browser-connector', 'bridge.json'), 'utf8')) as { token: string };
  return { server, port, dir, emitted, toolToken: tokenFile.token, enabled, turns, stops, gate };
}

async function pairAndConnect(h: Harness, clientId = 'browser-1', chromeSearch = false): Promise<{ ws: RawWs; token: string }> {
  const code = h.server.generatePairingCode().code;
  const paired = await post(h.port, '/pair', { code, extensionId: BROWSER_CONNECTOR_EXTENSION_ID, browserClientId: clientId, browserType: 'chrome', extensionVersion: '1.0.0', displayName: 'Google Chrome' }, { Origin: ORIGIN });
  expect(paired.status).toBe(200);
  const token = String(paired.json.token);
  const ws = await wsConnect(h.port, `/extension/v2?token=${token}`, ORIGIN);
  ws.send({
    type: 'extensionInfo',
    protocolVersion: BROWSER_CONNECTOR_PROTOCOL_VERSION,
    extensionVersion: '1.0.0',
    browserType: 'chrome',
    browserClientId: clientId,
    displayName: 'Google Chrome',
    capabilities: chromeSearch ? ['tabs', 'read', 'chrome-search'] : ['tabs', 'read'],
    relayToken: token,
  });
  const ready = await ws.waitFor((m) => m.type === 'connector/ready', 'connector/ready');
  expect(ready.instanceId).toBe(clientId);
  return { ws, token };
}

describe('S23 BrowserConnectorServer', () => {
  const cleanup: Array<() => Promise<void>> = [];
  afterEach(async () => {
    for (const fn of cleanup.reverse()) await fn().catch(() => undefined);
    cleanup.length = 0;
  });

  async function harness(): Promise<Harness> {
    const h = await createHarness();
    cleanup.push(async () => {
      await h.server.close();
      fs.rmSync(h.dir, { recursive: true, force: true });
    });
    return h;
  }

  it('routes web searches to a capable Chrome client without a server-side query', async () => {
    const h = await harness();
    const { ws } = await pairAndConnect(h, 'chrome-search-client', true);
    const result = post(h.port, '/tool', { tool: 'web_search', args: { query: 'browser query' } }, { Authorization: 'Bearer ' + h.toolToken });
    const request = await ws.waitFor((m) => m.type === 'invoke', 'search invocation');
    expect(request.method).toBe('tabs/search');
    expect(request.params).toEqual({ query: 'browser query' });
    ws.send({ type: 'result', id: request.id, ok: true, text: 'Search tab ready' });
    expect((await result).json.text).toContain('Search tab ready');
  });

  it('serves /app/info and rejects wrong origin, wrong code and disabled bridge', async () => {
    const h = await harness();
    const info = await new Promise<Record<string, unknown>>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: h.port, path: '/app/info' }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
      }).on('error', reject);
    });
    expect(info.name).toBe('Skein');
    expect(info.protocolVersion).toBe(BROWSER_CONNECTOR_PROTOCOL_VERSION);

    const code = h.server.generatePairingCode().code;
    const wrongOrigin = await post(h.port, '/pair', { code }, { Origin: 'https://evil.example' });
    expect(wrongOrigin.status).toBe(403);
    const wrongCode = await post(h.port, '/pair', { code: '000000' === code ? '111111' : '000000' }, { Origin: ORIGIN });
    expect(wrongCode.status).toBe(401);
    h.enabled.value = false;
    const disabled = await post(h.port, '/pair', { code }, { Origin: ORIGIN });
    expect(disabled.status).toBe(403);
    const disabledTool = await post(h.port, '/tool', { tool: 'list_tabs' }, { Authorization: `Bearer ${h.toolToken}` });
    expect(disabledTool.json.ok).toBe(false);
  });

  it('pairs, handshakes over /extension/v2, streams chat and revokes access', async () => {
    const h = await harness();
    const { ws, token } = await pairAndConnect(h);
    expect(h.server.getStatus().instances.map((i) => i.id)).toEqual(['browser-1']);

    ws.send({ type: 'chat/send', requestId: 'chat-1', params: { prompt: 'What is on this page?', modelId: 'm1', tab: { title: 'Example', url: 'https://example.com/' } } });
    const delta1 = await ws.waitFor((m) => m.type === 'chat/event' && (m.event as { type?: string }).type === 'delta' && (m.event as { text?: string }).text === 'Hello ', 'first delta');
    expect(delta1.requestId).toBe('chat-1');
    const delta2 = await ws.waitFor((m) => m.type === 'chat/event' && (m.event as { text?: string }).text === 'browser', 'second delta');
    expect(delta2.requestId).toBe('chat-1');
    await ws.waitFor((m) => m.type === 'chat/event' && (m.event as { type?: string }).type === 'done', 'done');

    // A bad WS origin or stale token is refused before any instance is created.
    await expect(wsConnect(h.port, `/extension/v2?token=${token}`, 'chrome-extension://other')).rejects.toThrow(/upgrade refused/);
    await expect(wsConnect(h.port, '/extension/v2?token=nope', ORIGIN)).rejects.toThrow(/upgrade refused/);

    h.server.revoke();
    await ws.waitFor((m) => m.type === 'connector/revoked', 'revoked message');
    expect(h.server.getStatus().instances).toHaveLength(0);
    await expect(wsConnect(h.port, `/extension/v2?token=${token}`, ORIGIN)).rejects.toThrow(/upgrade refused/);
    const oldCode = h.server.generatePairingCode().code;
    const oldTokenPair = await post(h.port, '/pair', { code: oldCode }, { Origin: ORIGIN });
    expect(String(oldTokenPair.json.token)).not.toBe(token);
  });

  it('hands the chat and its earlier messages to the engine', async () => {
    const h = await harness();
    const { ws } = await pairAndConnect(h);
    const history = [{ role: 'user', content: 'my name is Ann' }, { role: 'assistant', content: 'noted' }];
    ws.send({ type: 'chat/send', requestId: 'c1', params: { prompt: 'who am I?', chatId: 'chat-a', history: [...history, { role: 'system', content: 'x' }] } });
    await ws.waitFor((m) => m.type === 'chat/event' && (m.event as { type?: string }).type === 'done', 'done');
    expect(h.turns[0]).toMatchObject({ chatId: 'chat-a', history });
  });

  it('stops a turn whose session is still being created', async () => {
    const h = await harness();
    const { ws } = await pairAndConnect(h);
    let open = (): void => undefined;
    h.gate.wait = new Promise((resolve) => {
      open = resolve;
    });
    ws.send({ type: 'chat/send', requestId: 'c1', params: { prompt: 'hi' } });
    await vi.waitFor(() => expect(h.turns).toHaveLength(1));
    ws.send({ type: 'chat/stop', requestId: 'c1' });
    await ws.waitFor((m) => m.type === 'chat/event' && (m.event as { type?: string }).type === 'aborted', 'aborted');
    open();
    await vi.waitFor(() => expect(h.stops).toEqual(['c1', 'c1']));
    await vi.waitFor(() => expect(h.emitted.at(-1)?.event.type).toBe('done'));
    expect(ws.messages.filter((m) => (m.event as { type?: string } | undefined)?.type === 'delta')).toHaveLength(0);
  });

  it('asks for site permission, confirms dangerous clicks, logs actions and denies cleanly', async () => {
    const h = await harness();
    const { ws } = await pairAndConnect(h);
    let permissionRequests = 0;
    let confirmRequests = 0;
    let clicked = 0;
    let allowDangerous = false;

    const originalMessages = ws.messages;
    // Background loop: answers permission and confirmation requests like the side panel does.
    const seen = new Set<number>();
    const pump = setInterval(() => {
      for (const m of ws.messages.slice(0)) {
        const key = ws.messages.indexOf(m);
        if (seen.has(key)) continue;
        seen.add(key);
        if (m.type === 'permission/request') {
          permissionRequests += 1;
          const req = m.request as { id: string; origin: string };
          ws.send({ type: 'permissionResult', id: req.id, decision: 'allow', always: permissionRequests >= 2, readOnly: false });
        }
        if (m.type === 'confirm/request') {
          confirmRequests += 1;
          const req = m.request as { id: string; kind: string };
          ws.send({ type: 'confirmResult', id: req.id, approved: req.kind === 'dangerous-action' ? allowDangerous : false });
        }
        if (m.type === 'invoke') {
          const id = m.id as string;
          const method = m.method as string;
          const params = (m.params || {}) as Record<string, unknown>;
          if (method === 'page/inspect') {
            ws.send({ type: 'result', id, ok: true, data: { label: 'Submit order', type: 'submit', formSubmit: true, tab: { title: 'Example', url: 'https://example.com/' } } });
          } else if (method === 'page/click') {
            clicked += 1;
            ws.send({ type: 'result', id, ok: true, text: 'click ok', data: { tab: { title: 'Example', url: 'https://example.com/' } } });
          } else if (method === 'tab/context') {
            ws.send({ type: 'result', id, ok: true, text: 'Title: Example', data: { title: 'Example', url: params.origin, tab: { title: 'Example', url: 'https://example.com/' } } });
          } else {
            ws.send({ type: 'result', id, ok: true, text: 'ok', data: { tab: { title: 'Example', url: 'https://example.com/' } } });
          }
        }
      }
    }, 5);
    cleanup.push(async () => clearInterval(pump));

    // First read: permission requested once, then remembered because of "always".
    ws.send({ type: 'context/update', context: { title: 'Example', url: 'https://example.com/', id: 7 } });
    const read = await post(h.port, '/tool', { tool: 'read_tab', args: {} }, { Authorization: `Bearer ${h.toolToken}` });
    expect(read.json.ok).toBe(true);
    expect(permissionRequests).toBe(1);
    expect(h.server.getStatus().sitePermissions).toHaveLength(0);

    // Dangerous click: the first "act" prompt grants the site, then a separate confirmation denies it.
    const denied = await post(h.port, '/tool', { tool: 'click', args: { selector: '#buy' } }, { Authorization: `Bearer ${h.toolToken}` });
    expect(permissionRequests).toBe(2);
    expect(h.server.getStatus().sitePermissions).toEqual([expect.objectContaining({ origin: 'https://example.com', decision: 'allow', readOnly: false })]);
    expect(denied.json.ok).toBe(false);
    expect(String(denied.json.error)).toMatch(/cancelled/i);
    expect(clicked).toBe(0);
    expect(confirmRequests).toBe(1);

    // Allowed confirmation executes and is logged.
    allowDangerous = true;
    const allowed = await post(h.port, '/tool', { tool: 'click', args: { selector: '#buy' } }, { Authorization: `Bearer ${h.toolToken}` });
    expect(allowed.json.ok).toBe(true);
    expect(clicked).toBe(1);
    const log = h.server.getStatus().actionLog;
    expect(log.some((e) => e.action === 'Click Submit order' && e.outcome === 'ok')).toBe(true);
    expect(log.some((e) => e.outcome === 'denied')).toBe(true);
    expect(log.some((e) => e.outcome === 'ok')).toBe(true);
    expect(JSON.stringify(log)).not.toContain('secret');

    // Forbidden target is refused before asking anything.
    const forbidden = await post(h.port, '/tool', { tool: 'read_tab', args: { url: 'chrome://extensions' } }, { Authorization: `Bearer ${h.toolToken}` });
    expect(forbidden.json.ok).toBe(false);
    expect(String(forbidden.json.error)).toMatch(/cannot read/i);

    // Web search pushes Sources to the active chat.
    ws.send({ type: 'chat/send', requestId: 'chat-2', params: { prompt: 'search news' } });
    ws.send({ type: 'chat/event', requestId: 'chat-2', event: { type: 'accepted' } });
    const search = await post(h.port, '/tool', { tool: 'web_search', args: { query: 'skein' } }, { Authorization: `Bearer ${h.toolToken}` });
    expect(search.json.ok).toBe(true);
    expect(String(search.json.text)).toContain('engine: mock');
    await ws.waitFor((m) => m.type === 'chat/event' && (m.event as { type?: string }).type === 'sources', 'sources event');

    // Read-only site blocks mutating actions.
    h.server.setSitePermission('https://example.com', 'allow', true);
    const blocked = await post(h.port, '/tool', { tool: 'click', args: { selector: '#x' } }, { Authorization: `Bearer ${h.toolToken}` });
    expect(blocked.json.ok).toBe(false);
    expect(String(blocked.json.error)).toMatch(/reading only/i);

    // Log is bounded and can be cleared.
    h.server.clearActionLog();
    expect(h.server.getStatus().actionLog).toHaveLength(0);
    expect(originalMessages.length).toBeGreaterThan(0);
  });

  it('runs console/network/extract and extended actions, confirms risky ones and exposes the connector to the main app', async () => {
    const h = await harness();
    const { ws } = await pairAndConnect(h);
    const invocations: Array<{ method: string; params: Record<string, unknown> }> = [];
    let confirms = 0;
    let allowConfirm = false;
    const seen = new Set<number>();
    const pump = setInterval(() => {
      for (let i = 0; i < ws.messages.length; i += 1) {
        if (seen.has(i)) continue;
        seen.add(i);
        const m = ws.messages[i];
        if (m.type === 'permission/request') {
          const req = m.request as { id: string; description?: string };
          const act = /act on this page/.test(req.description || '');
          ws.send({ type: 'permissionResult', id: req.id, decision: 'allow', always: act, readOnly: false });
        }
        if (m.type === 'confirm/request') {
          confirms += 1;
          const req = m.request as { id: string };
          ws.send({ type: 'confirmResult', id: req.id, approved: allowConfirm });
        }
        if (m.type === 'invoke') {
          const id = m.id as string;
          const method = m.method as string;
          const params = (m.params || {}) as Record<string, unknown>;
          invocations.push({ method, params });
          const base = { tab: { title: 'Example', url: 'https://example.com/' } };
          if (method === 'page/inspect') {
            const dangerous = params.selector === '#buy';
            ws.send({ type: 'result', id, ok: true, data: { label: dangerous ? 'Submit order' : 'Plain item', formSubmit: dangerous, passwordField: false, ...base } });
          } else if (method === 'page/console') {
            ws.send({ type: 'result', id, ok: true, text: '[12:00:00] [log] hello', data: { entries: [{ level: 'log', text: 'hello' }], ...base } });
          } else if (method === 'page/network') {
            ws.send({ type: 'result', id, ok: true, text: 'GET 200 fetch https://example.com/api', data: { entries: [], ...base } });
          } else if (method === 'page/extract') {
            ws.send({ type: 'result', id, ok: true, text: 'Title: Example', data: { links: [], tables: [], fields: [], text_summary: 'Title: Example', ...base } });
          } else if (method === 'page/snapshot') {
            ws.send({ type: 'result', id, ok: true, text: '[e1] button "Go"', data: { refs: '[e1] button "Go"', mode: params.mode, count: 1, ...base } });
          } else if (method === 'page/hover') {
            ws.send({ type: 'result', id, ok: true, text: 'hover ok', data: { hovered: { label: 'Plain item' }, ...base } });
          } else {
            ws.send({ type: 'result', id, ok: true, text: `${method} ok`, data: { ...base } });
          }
        }
      }
    }, 5);
    cleanup.push(async () => clearInterval(pump));
    ws.send({ type: 'context/update', context: { title: 'Example', url: 'https://example.com/', id: 7 } });
    const auth = { Authorization: `Bearer ${h.toolToken}` };

    const con = await post(h.port, '/tool', { tool: 'console', args: { limit: 10 } }, auth);
    expect(con.json.ok).toBe(true);
    expect(con.json.text).toContain('[log] hello');
    const net = await post(h.port, '/tool', { tool: 'network', args: {} }, auth);
    expect(net.json.ok).toBe(true);
    expect(String(net.json.text)).toContain('GET 200 fetch');
    const ext = await post(h.port, '/tool', { tool: 'extract', args: { selector: '#form' } }, auth);
    expect(ext.json.ok).toBe(true);
    expect(invocations.find((x) => x.method === 'page/extract')?.params.selector).toBe('#form');

    const full = await post(h.port, '/tool', { tool: 'snapshot', args: { mode: 'full' } }, auth);
    expect(full.json.ok).toBe(true);
    expect(invocations.find((x) => x.method === 'page/snapshot')?.params.mode).toBe('full');
    const hover = await post(h.port, '/tool', { tool: 'hover', args: { selector: '#menu' } }, auth);
    expect(hover.json.ok).toBe(true);
    expect(invocations.some((x) => x.method === 'page/hover')).toBe(true);

    // Risky double-click on a submit-like control needs a separate confirmation; denying does not invoke it.
    allowConfirm = false;
    const deniedDbl = await post(h.port, '/tool', { tool: 'double_click', args: { selector: '#buy' } }, auth);
    expect(deniedDbl.json.ok).toBe(false);
    expect(String(deniedDbl.json.error)).toMatch(/cancelled/i);
    expect(invocations.some((x) => x.method === 'page/double_click')).toBe(false);
    expect(confirms).toBe(1);
    allowConfirm = true;
    const dbl = await post(h.port, '/tool', { tool: 'double_click', args: { selector: '#buy' } }, auth);
    expect(dbl.json.ok).toBe(true);
    expect(confirms).toBe(2);
    expect(invocations.filter((x) => x.method === 'page/double_click')).toHaveLength(1);
    const plainDbl = await post(h.port, '/tool', { tool: 'double_click', args: { selector: '#plain' } }, auth);
    expect(plainDbl.json.ok).toBe(true);
    expect(confirms).toBe(2);

    // press_key Enter is confirmed, Tab is not.
    allowConfirm = false;
    const deniedEnter = await post(h.port, '/tool', { tool: 'press_key', args: { key: 'Enter' } }, auth);
    expect(deniedEnter.json.ok).toBe(false);
    expect(confirms).toBe(3);
    const tabKey = await post(h.port, '/tool', { tool: 'press_key', args: { key: 'Tab' } }, auth);
    expect(tabKey.json.ok).toBe(true);
    expect(confirms).toBe(3);
    expect(invocations.some((x) => x.method === 'page/press_key' && x.params.key === 'Tab')).toBe(true);

    const drag = await post(h.port, '/tool', { tool: 'drag', args: { selector: '#plain', toSelector: '#drop' } }, auth);
    expect(drag.json.ok).toBe(true);
    expect(invocations.find((x) => x.method === 'page/drag')?.params.toSelector).toBe('#drop');
    const scrollTo = await post(h.port, '/tool', { tool: 'scroll_to', args: { selector: '#footer' } }, auth);
    expect(scrollTo.json.ok).toBe(true);
    const waitFor = await post(h.port, '/tool', { tool: 'wait_for', args: { selector: '#done', state: 'visible', timeoutMs: 1000 } }, auth);
    expect(waitFor.json.ok).toBe(true);
    expect(invocations.some((x) => x.method === 'page/wait_for' && x.params.timeoutMs === 1000)).toBe(true);

    const log = h.server.getStatus().actionLog;
    expect(log.some((e) => e.action === 'Read console' && e.outcome === 'ok')).toBe(true);
    expect(log.some((e) => e.action === 'Inspect network' && e.outcome === 'ok')).toBe(true);
    expect(log.some((e) => e.action === 'Extract page data' && e.outcome === 'ok')).toBe(true);
    expect(log.some((e) => e.action === 'Accessibility snapshot (full)' && e.outcome === 'ok')).toBe(true);
    expect(log.some((e) => e.action === 'Hover Plain item' && e.outcome === 'ok')).toBe(true);
    expect(log.some((e) => e.action === 'Press Enter' && e.outcome === 'denied')).toBe(true);

    // G7: the main app uses the same server to read a paired tab; without a browser the error is explicit.
    const providerRead = await h.server.invokeFromProvider('read_tab', {});
    expect(providerRead.ok).toBe(true);
    h.server.revoke();
    await expect(h.server.invokeFromProvider('read_tab', {})).rejects.toThrow(/No browser is connected/);
  });

  describe('S30 site policy follows the tab the action really runs on', () => {
    const TABS: Record<number, { id: number; title: string; url: string }> = {
      7: { id: 7, title: 'Allowed', url: 'https://allowed.example/' },
      9: { id: 9, title: 'Shop', url: 'https://shop.example/' },
    };

    /** Fake browser with two tabs; the submit button exists only in tab 9. */
    async function twoTabs() {
      const h = await harness();
      const { ws } = await pairAndConnect(h);
      const browser: { active: number; approve: boolean; page?: Record<string, unknown> } = { active: 7, approve: false };
      const invocations: Array<{ method: string; params: Record<string, unknown> }> = [];
      const asked: string[] = [];
      let confirms = 0;
      let next = 0;
      const pump = setInterval(() => {
        for (; next < ws.messages.length; next += 1) {
          const m = ws.messages[next];
          if (m.type === 'permission/request') {
            const req = m.request as { id: string; origin: string };
            asked.push(req.origin);
            ws.send({ type: 'permissionResult', id: req.id, decision: 'deny', always: false, readOnly: false });
          } else if (m.type === 'confirm/request') {
            confirms += 1;
            ws.send({ type: 'confirmResult', id: (m.request as { id: string }).id, approved: browser.approve });
          } else if (m.type === 'invoke') {
            const method = String(m.method);
            const params = (m.params || {}) as Record<string, unknown>;
            const tab = TABS[Number(params.tabId) || browser.active];
            if (method !== 'tab/info') invocations.push({ method, params });
            const data = method === 'page/inspect' ? { label: tab.id === 9 ? 'Submit order' : 'Plain', formSubmit: tab.id === 9, passwordField: false, tab } : { tab, page: browser.page };
            ws.send({ type: 'result', id: m.id as string, ok: true, text: `${method} ok`, data });
          }
        }
      }, 5);
      cleanup.push(async () => clearInterval(pump));
      ws.send({ type: 'context/update', context: TABS[7] });
      const call = (tool: string, args: Record<string, unknown>) =>
        post(h.port, '/tool', { tool, args }, { Authorization: `Bearer ${h.toolToken}` }).then((r) => r.json);
      return { h, ws, browser, invocations, asked, call, confirms: () => confirms };
    }

    it.each(['click', 'double_click', 'right_click', 'drag'])('%s inspects the requested tab, so a submit button there needs confirmation', async (tool) => {
      const t = await twoTabs();
      t.h.server.setSitePermission('https://shop.example', 'allow', false);
      const res = await t.call(tool, { selector: '#buy', toSelector: '#x', tabId: 9 });
      expect(res.ok).toBe(false);
      expect(t.confirms()).toBe(1);
      expect(t.invocations.map((i) => i.method)).toEqual(['page/inspect']);
    });

    describe('the page shown after an action', () => {
      const landed = { url: 'https://shop.example/cart', text: 'ELEMENTS', brief: 'BRIEF', allowAllSites: false };

      it.each([
        { site: 'allow' as const, allowAllSites: false, shown: 'ELEMENTS' },
        { site: 'deny' as const, allowAllSites: true, shown: 'BRIEF' },
        { site: null, allowAllSites: false, shown: 'BRIEF' },
        { site: null, allowAllSites: true, shown: 'ELEMENTS' },
      ])('site $site, all sites $allowAllSites: $shown', async ({ site, allowAllSites, shown }) => {
        const t = await twoTabs();
        t.h.server.setSitePermission('https://allowed.example', 'allow', false);
        if (site) t.h.server.setSitePermission('https://shop.example', site, false);
        t.browser.page = { ...landed, allowAllSites };
        const res = await t.call('scroll', { deltaY: 10 });
        expect(res.text).toBe(`page/scroll ok\n${shown}`);
        expect(res.data).not.toHaveProperty('page');
      });

      it('leaves the result alone when the browser reports no page', async () => {
        const t = await twoTabs();
        t.h.server.setSitePermission('https://allowed.example', 'allow', false);
        expect((await t.call('scroll', { deltaY: 10 })).text).toBe('page/scroll ok');
      });
    });

    it('scroll runs in the requested tab', async () => {
      const t = await twoTabs();
      t.h.server.setSitePermission('https://shop.example', 'allow', false);
      expect((await t.call('scroll', { deltaY: 10, tabId: 9 })).ok).toBe(true);
      expect(t.invocations.at(-1)?.params.tabId).toBe(9);
    });

    it('a url argument cannot stand in for the address of the tab', async () => {
      const t = await twoTabs();
      t.h.server.setSitePermission('https://allowed.example', 'allow', false);
      t.browser.active = 9;
      const res = await t.call('read_tab', { url: 'https://allowed.example/' });
      expect(res.ok).toBe(false);
      expect(t.asked).toEqual(['https://shop.example']);
      expect(t.invocations).toHaveLength(0);
    });

    it('addressing a background tab does not change which site the next call is checked against', async () => {
      const t = await twoTabs();
      t.h.server.setSitePermission('https://allowed.example', 'allow', false);
      t.browser.active = 9;
      t.ws.send({ type: 'context/update', context: TABS[9] });
      expect((await t.call('read_tab', { tabId: 7 })).ok).toBe(true);
      expect((await t.call('read_tab', {})).ok).toBe(false);
      expect(t.asked).toEqual(['https://shop.example']);
    });

    it.each(['screenshot', 'back', 'forward', 'reload'])('%s acts on the active tab and is checked against it', async (tool) => {
      const t = await twoTabs();
      t.h.server.setSitePermission('https://allowed.example', 'allow', false);
      t.browser.active = 9;
      expect((await t.call(tool, { tabId: 7 })).ok).toBe(false);
      expect(t.asked).toEqual(['https://shop.example']);
      expect(t.invocations).toHaveLength(0);
    });

    it('does not write the site search query to the action log', async () => {
      const t = await twoTabs();
      t.h.server.setSitePermission('https://allowed.example', 'allow', false);
      expect((await t.call('search_site', { query: 'private words' })).ok).toBe(true);
      const log = t.h.server.getStatus().actionLog;
      expect(log.at(-1)).toMatchObject({ action: 'Search on site', detail: 'https://allowed.example' });
      expect(JSON.stringify(log)).not.toContain('private words');
    });
  });

  it('uses the active instance when several browsers are connected', async () => {
    const h = await harness();
    const first = await pairAndConnect(h, 'browser-1');
    // Second instance connects with its own token from a new pairing.
    const code2 = h.server.generatePairingCode().code;
    const paired2 = await post(h.port, '/pair', { code: code2, extensionId: BROWSER_CONNECTOR_EXTENSION_ID, browserClientId: 'browser-2', browserType: 'edge', extensionVersion: '1.0.0', displayName: 'Edge' }, { Origin: ORIGIN });
    const token2 = String(paired2.json.token);
    const ws2 = await wsConnect(h.port, `/extension/v2?token=${token2}`, ORIGIN);
    ws2.send({ type: 'extensionInfo', protocolVersion: BROWSER_CONNECTOR_PROTOCOL_VERSION, extensionVersion: '1.0.0', browserType: 'edge', browserClientId: 'browser-2', displayName: 'Edge', capabilities: [] });
    await ws2.waitFor((m) => m.type === 'connector/ready', 'ready 2');
    expect(h.server.getStatus().instances).toHaveLength(2);
    expect(h.server.getStatus().activeInstanceId).toBe('browser-1');
    h.server.setActiveInstance('browser-2');
    expect(h.server.getStatus().activeInstanceId).toBe('browser-2');
    expect(h.server.getStatus().instances.find((i) => i.id === 'browser-2')?.active).toBe(true);
    first.ws.close();
    ws2.close();
  });

  it('reuses the pairing token across Skein restarts with a new client id and no new code', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-conn-restart-'));
    cleanup.push(async () => fs.rmSync(dir, { recursive: true, force: true }));
    const make = () =>
      new BrowserConnectorServer({
        dataDir: dir,
        extensionId: BROWSER_CONNECTOR_EXTENSION_ID,
        getEnabled: () => true,
        getModels: () => [],
        getAppInfo: () => ({ name: 'Skein', version: '1.0.0' }),
        startCompanionTurn: async () => ({ sessionId: 'sess' }),
        stopCompanionTurn: async () => undefined,
        searchWeb: async () => ({ engine: 'none', items: [] }),
      });
    const first = make();
    cleanup.push(() => first.close());
    const port1 = await first.ensureStarted();
    const code = first.generatePairingCode().code;
    const paired = await post(
      port1,
      '/pair',
      { code, extensionId: BROWSER_CONNECTOR_EXTENSION_ID, browserClientId: 'browser-first', browserType: 'chrome', extensionVersion: '1.0.0', displayName: 'Google Chrome' },
      { Origin: ORIGIN },
    );
    expect(paired.status).toBe(200);
    const token = String(paired.json.token);
    expect(token.length).toBeGreaterThan(20);
    await first.close();

    // Second app start on the same dataDir: same token, fresh pairing code not required.
    const second = make();
    cleanup.push(() => second.close());
    const port2 = await second.ensureStarted();
    const ws = await wsConnect(port2, `/extension/v2?token=${token}`, ORIGIN);
    ws.send({
      type: 'extensionInfo',
      protocolVersion: BROWSER_CONNECTOR_PROTOCOL_VERSION,
      extensionVersion: '1.0.0',
      browserType: 'chrome',
      browserClientId: 'browser-second',
      displayName: 'Google Chrome',
      capabilities: ['tabs', 'read'],
      relayToken: token,
    });
    const ready = await ws.waitFor((m) => m.type === 'connector/ready', 'connector/ready after restart');
    expect(ready.instanceId).toBe('browser-second');
    expect(second.getStatus().instances.map((i) => i.id)).toEqual(['browser-second']);
    ws.close();
  });

  it('serves the extension update.xml and skein.crx on a stable loopback port', async () => {
    const h = await harness();
    const install = h.server.getStatus().extensionInstall;
    expect(install.extensionId).toBe(BROWSER_CONNECTOR_EXTENSION_ID);
    expect(install.updatePort).toBeGreaterThan(0);
    expect(install.updateUrl).toBe(`http://127.0.0.1:${install.updatePort}/extension/update.xml`);
    const xml = await new Promise<{ status: number; text: string }>((resolve, reject) => {
      http
        .get(install.updateUrl!, (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }));
        })
        .on('error', reject);
    });
    expect(xml.status).toBe(200);
    expect(xml.text).toContain(`appid='${BROWSER_CONNECTOR_EXTENSION_ID}'`);
    expect(xml.text).toContain(`codebase='http://127.0.0.1:${install.updatePort}/extension/skein.crx'`);
    const distManifest = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../../resources/browser-companion/dist/manifest.json'), 'utf8')) as { version: string };
    expect(xml.text).toContain("version='" + distManifest.version + "'");
    expect(fs.existsSync(path.join(h.dir, 'browser-connector', 'extension-update.json'))).toBe(true);
  });

  it('forwards wait_for state="gone" without coercing it to visible (SK-QA-002)', async () => {
    const h = await harness();
    const { ws } = await pairAndConnect(h);
    h.server.setSitePermission('https://example.test', 'allow', false);
    const seen: Array<{ method: string; params: Record<string, unknown> }> = [];
    const seenIdx = new Set<number>();
    const pump = setInterval(() => {
      for (let i = 0; i < ws.messages.length; i += 1) {
        if (seenIdx.has(i)) continue;
        seenIdx.add(i);
        const m = ws.messages[i];
        if (m.type === 'invoke') {
          const id = String(m.id);
          const method = String(m.method);
          const params = (m.params || {}) as Record<string, unknown>;
          seen.push({ method, params });
          if (method === 'tab/info') {
            ws.send({ type: 'result', id, ok: true, data: { tab: { id: 7, title: 'T', url: 'https://example.test/page' } } });
          } else if (method === 'page/wait_for') {
            ws.send({ type: 'result', id, ok: true, text: 'gone ok', data: { tab: { id: 7, title: 'T', url: 'https://example.test/page' }, condition: 'gone' } });
          }
        }
      }
    }, 5);
    cleanup.push(async () => clearInterval(pump));
    ws.send({ type: 'context/update', context: { title: 'T', url: 'https://example.test/page', id: 7 } });
    const res = await h.server.invokeFromProvider('wait_for', { selector: '#spinner', state: 'gone', timeoutMs: 2000 });
    expect(res.ok).toBe(true);
    const waitCall = seen.find((c) => c.method === 'page/wait_for');
    expect(waitCall?.params.state).toBe('gone');
    ws.close();
  });
});
