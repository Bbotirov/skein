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
