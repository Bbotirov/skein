import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyEffortToChatBody,
  ModelProxy,
  resolveEffortForBody,
  type ProxyTarget,
} from '../modelProxy';

const servers: http.Server[] = [];
const proxies: ModelProxy[] = [];

async function startRecorder(): Promise<{ base: string; recorded: Array<{ body: string; headers: http.IncomingHttpHeaders }> }> {
  const recorded: Array<{ body: string; headers: http.IncomingHttpHeaders }> = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
    });
    req.on('end', () => {
      recorded.push({ body, headers: { ...req.headers } });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return { base: `http://127.0.0.1:${port}`, recorded };
}

afterEach(async () => {
  for (const p of proxies.splice(0)) p.stop();
  await Promise.all(
    servers.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve()))),
  );
});

describe('S29-K1 model proxy reasoning effort', () => {
  it('adds reasoning_effort to JSON chat bodies and maps off to none', () => {
    expect(applyEffortToChatBody('{"model":"deepseek-v4.1-flash","messages":[]}', 'high')).toBe(
      '{"model":"deepseek-v4.1-flash","messages":[],"reasoning_effort":"high"}',
    );
    expect(applyEffortToChatBody('{"model":"m"}', 'off')).toBe('{"model":"m","reasoning_effort":"none"}');
    expect(applyEffortToChatBody('{"model":"m","reasoning_effort":"none"}', 'off')).toBeNull();
    expect(applyEffortToChatBody('not json', 'high')).toBeNull();
    expect(applyEffortToChatBody('{"messages":[]}', 'high')).toBeNull();
  });

  it('resolves the session effort only with a valid model and value', () => {
    const resolver = (_p: string, sid: string, model: string) =>
      sid === 's1' && model === 'deepseek-v4.1-flash' ? ('medium' as const) : null;
    expect(resolveEffortForBody('{"model":"deepseek-v4.1-flash"}', resolver, 'p', 's1')).toBe('medium');
    expect(resolveEffortForBody('{"model":"other"}', resolver, 'p', 's1')).toBeNull();
    expect(resolveEffortForBody('bad', resolver, 'p', 's1')).toBeNull();
  });

  it('injects the effort, strips private session headers, and leaves unselected bodies untouched', async () => {
    const up = await startRecorder();
    const targets: Record<string, ProxyTarget> = {
      p: { baseUrl: up.base, apiKey: 'sk-test', protocol: 'openai' },
    };
    const proxy = new ModelProxy({
      resolve: (id) => targets[id] ?? null,
      resolveEffort: (_p, sid, model) =>
        sid === 'sess-1' && model === 'deepseek-v4.1-flash' ? 'high' : null,
    });
    proxies.push(proxy);
    await proxy.start();
    const ep = proxy.endpointFor('p', 'openai');
    const url = `${ep.apiUrl}/${ep.basePath}`;
    await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'agent-session-id': 'sess-1',
        'agent-tool-call-request-id': 'call-1',
      },
      body: JSON.stringify({ model: 'deepseek-v4.1-flash', messages: [] }),
    });
    await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'deepseek-v4.1-flash', messages: [], temperature: 0.2 }),
    });
    expect(up.recorded).toHaveLength(2);
    expect(JSON.parse(up.recorded[0].body).reasoning_effort).toBe('high');
    expect(up.recorded[0].headers['agent-session-id']).toBeUndefined();
    expect(up.recorded[0].headers['agent-tool-call-request-id']).toBeUndefined();
    expect(JSON.parse(up.recorded[1].body).reasoning_effort).toBeUndefined();
    expect(up.recorded[1].headers['agent-session-id']).toBeUndefined();
  });
});

describe('S29-K1b model proxy effort fallback', () => {
  async function startPicker(reject: (effort: string | undefined) => boolean): Promise<{ base: string; recorded: string[] }> {
    const recorded: string[] = [];
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => {
        body += c;
      });
      req.on('end', () => {
        recorded.push(body);
        const effort = (JSON.parse(body) as { reasoning_effort?: string }).reasoning_effort;
        if (reject(effort)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end('{"message":"Invalid request","type":"Bad Request","code":400}');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    return { base: `http://127.0.0.1:${port}`, recorded };
  }

  function makeProxy(base: string, effort: 'max' | 'medium'): ModelProxy {
    const targets: Record<string, ProxyTarget> = {
      p: { baseUrl: base, apiKey: 'sk-test', protocol: 'openai' },
    };
    const proxy = new ModelProxy({
      resolve: (id) => targets[id] ?? null,
      resolveEffort: (_p, sid, model) => (sid === 'sess-1' && model === 'qwen/qwen4-35b-a3b' ? effort : null),
    });
    proxies.push(proxy);
    return proxy;
  }

  it('retries with "high" when the provider rejects "max" (NVIDIA NIM qwen4 returns 400 for max)', async () => {
    const up = await startPicker((effort) => effort === 'max' || effort === 'medium');
    const proxy = makeProxy(up.base, 'max');
    await proxy.start();
    const ep = proxy.endpointFor('p', 'openai');
    const res = await fetch(`${ep.apiUrl}/${ep.basePath}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'agent-session-id': 'sess-1' },
      body: JSON.stringify({ model: 'qwen/qwen4-35b-a3b', messages: [] }),
    });
    expect(res.status).toBe(200);
    expect(up.recorded).toHaveLength(2);
    expect(JSON.parse(up.recorded[0]).reasoning_effort).toBe('max');
    expect(JSON.parse(up.recorded[1]).reasoning_effort).toBe('high');
  });

  it('falls back to the original body without reasoning_effort when high is rejected too', async () => {
    const up = await startPicker((effort) => effort !== undefined);
    const proxy = makeProxy(up.base, 'medium');
    await proxy.start();
    const ep = proxy.endpointFor('p', 'openai');
    const res = await fetch(`${ep.apiUrl}/${ep.basePath}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'agent-session-id': 'sess-1' },
      body: JSON.stringify({ model: 'qwen/qwen4-35b-a3b', messages: [], temperature: 0.1 }),
    });
    expect(res.status).toBe(200);
    expect(up.recorded).toHaveLength(3);
    expect(JSON.parse(up.recorded[0]).reasoning_effort).toBe('medium');
    expect(JSON.parse(up.recorded[1]).reasoning_effort).toBe('high');
    expect(JSON.parse(up.recorded[2]).reasoning_effort).toBeUndefined();
    expect(JSON.parse(up.recorded[2]).temperature).toBe(0.1);
  });

  it('passes the provider 400 through unchanged when no effort was injected', async () => {
    const up = await startPicker(() => true);
    const proxy = makeProxy(up.base, 'max');
    await proxy.start();
    const ep = proxy.endpointFor('p', 'openai');
    const res = await fetch(`${ep.apiUrl}/${ep.basePath}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'qwen/qwen4-35b-a3b', messages: [] }),
    });
    expect(res.status).toBe(400);
    expect(up.recorded).toHaveLength(1);
    expect(JSON.parse(up.recorded[0]).reasoning_effort).toBeUndefined();
  });

  it('retries on an HTTP 200 stream carrying an SSE error frame (NIM) and caches the working effort', async () => {
    const recorded: Array<{ reasoning_effort?: string }> = [];
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => {
        body += c;
      });
      req.on('end', () => {
        const parsed = JSON.parse(body) as { reasoning_effort?: string };
        recorded.push(parsed);
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        if (parsed.reasoning_effort === undefined || parsed.reasoning_effort === 'high') {
          res.end('data: {"id":"c1","choices":[{"index":0,"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n');
        } else {
          res.end('data: {"error":{"message":"Invalid request","type":"invalid_request_error","code":400}}\n\ndata: [DONE]\n\n');
        }
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const targets: Record<string, ProxyTarget> = {
      p: { baseUrl: `http://127.0.0.1:${port}`, apiKey: 'sk-test', protocol: 'openai' },
    };
    const proxy = new ModelProxy({
      resolve: (id) => targets[id] ?? null,
      resolveEffort: (_p, sid, model) => (sid === 'sess-1' && model === 'qwen/qwen4-35b-a3b' ? 'max' : null),
    });
    proxies.push(proxy);
    await proxy.start();
    const ep = proxy.endpointFor('p', 'openai');
    const doReq = () =>
      fetch(`${ep.apiUrl}/${ep.basePath}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'agent-session-id': 'sess-1' },
        body: JSON.stringify({ model: 'qwen/qwen4-35b-a3b', messages: [], stream: true }),
      });
    const r1 = await doReq();
    const t1 = await r1.text();
    expect(r1.status).toBe(200);
    expect(t1).toContain('"content":"OK"');
    expect(recorded.map((x) => x.reasoning_effort)).toEqual(['max', 'high']);
    const r2 = await doReq();
    const t2 = await r2.text();
    expect(r2.status).toBe(200);
    expect(t2).toContain('"content":"OK"');
    expect(recorded.map((x) => x.reasoning_effort)).toEqual(['max', 'high', 'high']);
  });
});
