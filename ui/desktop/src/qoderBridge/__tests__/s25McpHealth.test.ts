// @vitest-environment node
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { probeMcpServer } from '../mcpHealth';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-mcp-health-'));
const goodServer = path.join(dir, 'good.js');
fs.writeFileSync(
  goodServer,
  `const rl = require('readline').createInterface({ input: process.stdin });
rl.on('line', (l) => {
  const m = JSON.parse(l);
  if (m.method === 'initialize') process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } } }) + '\\n');
  if (m.method === 'tools/list') process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { tools: [{ name: 'a' }, { name: 'b' }, { name: process.env.EXTRA_TOOL || 'c' }] } }) + '\\n');
});`,
);
const crashServer = path.join(dir, 'crash.js');
fs.writeFileSync(crashServer, `console.error('missing API key'); process.exit(3);`);

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('S25 M-P1 MCP health is a real handshake', () => {
  it('stdio: initialize + tools/list against a live process', async () => {
    const h = await probeMcpServer({ type: 'stdio', command: process.execPath, args: [goodServer], env: { EXTRA_TOOL: 'x' } }, 10_000);
    expect(h).toMatchObject({ ok: true, source: 'probe', toolCount: 3, serverName: 'fake' });
    expect(h.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('stdio: a server that exits reports its exit code and stderr', async () => {
    const h = await probeMcpServer({ type: 'stdio', command: process.execPath, args: [crashServer], env: {} }, 10_000);
    expect(h.ok).toBe(false);
    expect(h.error).toMatch(/code 3/);
    expect(h.error).toMatch(/missing API key/);
  });

  it('stdio: a missing command fails instead of hanging', async () => {
    const h = await probeMcpServer({ type: 'stdio', command: path.join(dir, 'nope.exe'), args: [], env: {} }, 5_000);
    expect(h.ok).toBe(false);
  });

  it('http: streamable HTTP initialize + tools/list, 401 means auth required', async () => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        if (req.headers.authorization !== 'Bearer ok') {
          res.writeHead(401).end();
          return;
        }
        const m = body ? JSON.parse(body) : {};
        if (m.method === 'notifications/initialized') return void res.writeHead(202).end();
        const result = m.method === 'initialize' ? { serverInfo: { name: 'web' } } : { tools: [{ name: 't' }] };
        res.writeHead(200, { 'content-type': 'text/event-stream', 'mcp-session-id': 's1' });
        res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: m.id, result })}\n\n`);
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/mcp`;
    try {
      const ok = await probeMcpServer({ type: 'http', url, headers: { Authorization: 'Bearer ok' } }, 5_000);
      expect(ok).toMatchObject({ ok: true, toolCount: 1, serverName: 'web' });
      const denied = await probeMcpServer({ type: 'http', url, headers: {} }, 5_000);
      expect(denied).toMatchObject({ ok: false, error: 'Authorization required (HTTP 401)' });
    } finally {
      server.close();
    }
  });
});
