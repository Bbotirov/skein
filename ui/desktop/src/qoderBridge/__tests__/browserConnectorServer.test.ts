// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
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
}

async function createHarness(): Promise<Harness> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-conn-server-'));
  const emitted: Array<{ sessionId: string; event: StreamEvent }> = [];
  const enabled = { value: true };
  let server!: BrowserConnectorServer;
  server = new BrowserConnectorServer({
    dataDir: dir,
    extensionId: BROWSER_CONNECTOR_EXTENSION_ID,
    getEnabled: () => enabled.value,
    getModels: () => [{ id: 'm1', label: 'Model One', provider: 'local', isDefault: true }],
    getAppInfo: () => ({ name: 'Skein', version: '1.0.0' }),
    startCompanionTurn: async (req: BrowserConnectorChatRequest) => {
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
    stopCompanionTurn: async () => undefined,
    searchWeb: async (query) => ({
      engine: 'mock',
      items: [{ title: `Result for ${query}`, url: 'https://example.com/r', snippet: 'snippet' }],
    }),
  });
  const port = await server.ensureStarted();
  const tokenFile = JSON.parse(fs.readFileSync(path.join(dir, 'browser-connector', 'bridge.json'), 'utf8')) as { token: string };
  return { server, port, dir, emitted, toolToken: tokenFile.token, enabled };
}

async function pairAndConnect(h: Harness, clientId = 'browser-1'): Promise<{ ws: RawWs; token: string }> {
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
    capabilities: ['tabs', 'read'],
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
});
