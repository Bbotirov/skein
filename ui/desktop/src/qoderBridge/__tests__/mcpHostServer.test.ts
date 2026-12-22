// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { McpServer } from '@agentclientprotocol/sdk/unstable';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { McpHostServer } from '../mcpHostServer';

const SERVERS_DIR = path.resolve('resources/mcp-servers');
const STDIO_MODULE = `file:///${path.join(SERVERS_DIR, 'mcp-stdio.mjs').replaceAll('\\', '/')}`;
const TOOLS = [{ name: 'echo', inputSchema: { type: 'object' } }];

let dir: string;
let host: McpHostServer;

function script(name: string): string {
  const file = path.join(dir, `${name}.mjs`);
  fs.writeFileSync(
    file,
    `import fs from 'node:fs';
import { runStdioMcpServer } from '${STDIO_MODULE}';
process.on('exit', () => fs.writeFileSync(process.env.EXIT_FILE, 'done'));
runStdioMcpServer({ name: '${name}', tools: ${JSON.stringify(TOOLS)}, handlers: {
  echo: ({ text }) => process.env.LABEL + ':' + process.env.PATH_LIKE + ':' + text,
  crash: () => process.exit(3),
  wait: (_a, { signal }) => new Promise((r) => signal.addEventListener('abort', () => { fs.writeFileSync(process.env.ABORT_FILE, 'x'); r('aborted'); })),
} });`,
  );
  return file;
}

const stdio = (name: string, label: string): McpServer => ({
  name,
  command: process.execPath,
  args: [script(name)],
  env: [
    { name: 'LABEL', value: label },
    { name: 'EXIT_FILE', value: path.join(dir, `${name}.exit`) },
    { name: 'ABORT_FILE', value: path.join(dir, `${name}.abort`) },
  ],
});

interface HttpConfig {
  url: string;
  headers: Array<{ name: string; value: string }>;
}

const asHttp = (server: McpServer) => server as unknown as HttpConfig;

async function rpc(server: McpServer, body: object, init: RequestInit = {}) {
  const { url, headers } = asHttp(server);
  const res = await fetch(url, {
    method: 'POST',
    headers: Object.fromEntries(headers.map((h) => [h.name, h.value])),
    body: JSON.stringify({ jsonrpc: '2.0', ...body }),
    ...init,
  });
  return { status: res.status, body: res.status === 200 ? await res.json() : null };
}

const call = (id: number, name: string, args: object = {}) => ({ id, method: 'tools/call', params: { name, arguments: args } });

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-mcp-host-'));
  host = new McpHostServer({
    hostScript: () => path.join(SERVERS_DIR, 'mcp-host.mjs'),
    inheritedEnv: () => ({ ...process.env, Path_Like: 'inherited' }),
  });
  await host.ensureStarted();
});

afterEach(async () => {
  await host.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('McpHostServer', () => {
  it('serves several servers from one child process, each with its own env', async () => {
    const a = host.hosted(stdio('a', 'A'));
    const b = host.hosted(stdio('b', 'B'));
    const [ra, rb] = await Promise.all([rpc(a, call(1, 'echo', { text: 'x' })), rpc(b, call(1, 'echo', { text: 'y' }))]);
    expect(ra.body).toMatchObject({ id: 1, result: { content: [{ text: 'A:inherited:x' }] } });
    expect(rb.body).toMatchObject({ id: 1, result: { content: [{ text: 'B:inherited:y' }] } });
    expect(host.childPid).toBeGreaterThan(0);
  });

  it('gives the same address for the same setup and lists the tools', async () => {
    const a = host.hosted(stdio('a', 'A'));
    expect(host.hosted(stdio('a', 'A'))).toEqual(a);
    expect(asHttp(host.hosted(stdio('a', 'other'))).url).not.toBe(asHttp(a).url);
    expect((await rpc(a, { id: 0, method: 'initialize' })).body.result.serverInfo.name).toBe('a');
    expect((await rpc(a, { method: 'notifications/initialized' })).status).toBe(202);
    expect((await rpc(a, { id: 2, method: 'tools/list' })).body).toMatchObject({ id: 2, result: { tools: TOOLS } });
    expect((await rpc(a, { id: 3, method: 'tools/list' })).body).toMatchObject({ id: 3, result: { tools: TOOLS } });
  });

  it('refuses requests without the token and unknown servers', async () => {
    const a = host.hosted(stdio('a', 'A'));
    expect((await rpc(a, call(1, 'echo'), { headers: {} })).status).toBe(401);
    expect((await rpc({ ...a, url: asHttp(a).url.replace(/\/[0-9a-f]{24}\//, '/nope/') } as McpServer, call(1, 'echo'))).status).toBe(404);
    expect(host.childPid).toBeNull();
  });

  it('reports a crashed server and starts it again, leaving the others alone', async () => {
    const a = host.hosted(stdio('a', 'A'));
    const b = host.hosted(stdio('b', 'B'));
    const waiting = rpc(b, call(1, 'echo', { text: 'ok' }));
    expect((await rpc(a, call(1, 'crash'))).body.error.message).toContain('a stopped');
    expect((await waiting).body.result.content[0].text).toBe('B:inherited:ok');
    expect((await rpc(a, call(2, 'echo', { text: 'again' }))).body.result.content[0].text).toBe('A:inherited:again');
  });

  it('cancels a call by notification and by a dropped connection', async () => {
    const a = host.hosted(stdio('a', 'A'));
    await rpc(a, call(1, 'echo'));
    const waiting = rpc(a, call(7, 'wait'));
    await new Promise((resolve) => setTimeout(resolve, 100));
    await rpc(a, { method: 'notifications/cancelled', params: { requestId: 7 } });
    expect((await waiting).body.result.content[0].text).toBe('aborted');

    const abortFile = path.join(dir, 'a.abort');
    fs.rmSync(abortFile);
    const controller = new AbortController();
    const dropped = rpc(a, call(8, 'wait'), { signal: controller.signal }).catch(() => 'dropped');
    await new Promise((resolve) => setTimeout(resolve, 100));
    controller.abort();
    expect(await dropped).toBe('dropped');
    await vi.waitFor(() => expect(fs.existsSync(abortFile)).toBe(true), { timeout: 3000 });
  });

  it('lets servers clean up when it closes', async () => {
    const a = host.hosted(stdio('a', 'A'));
    await rpc(a, call(1, 'echo'));
    await host.close();
    await vi.waitFor(() => expect(fs.existsSync(path.join(dir, 'a.exit'))).toBe(true), { timeout: 3000 });
  });
});
