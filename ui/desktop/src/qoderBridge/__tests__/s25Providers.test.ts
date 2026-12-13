import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { joinUpstream, ModelProxy, proxyBasePath, type ProxyTarget } from '../modelProxy';
import { writeProxiedProviderFile } from '../providerConfig';
import { resolveRecapTarget } from '../recapHost';
import { authHeadersFor, isLocalBaseUrl, normalizeBaseUrl } from '../../shared/modelEndpoint';
import type { ModelProviderConfig } from '../../shared/settings';

const KEY = 'sk-s25-0123456789abcdef';

describe('S25-K provider protocols: helpers', () => {
  it('maps each protocol to the path goose posts to', () => {
    expect(proxyBasePath('openai')).toBe('chat/completions');
    expect(proxyBasePath('openai-responses')).toBe('responses');
    expect(proxyBasePath('anthropic')).toBe('v1/messages');
  });

  it('joins a /v1 Base URL with v1/messages once', () => {
    expect(joinUpstream('https://api.anthropic.com', 'v1/messages')).toBe('https://api.anthropic.com/v1/messages');
    expect(joinUpstream('https://api.anthropic.com/v1', 'v1/messages')).toBe('https://api.anthropic.com/v1/messages');
    expect(joinUpstream('https://api.example.com/v1/', 'chat/completions')).toBe('https://api.example.com/v1/chat/completions');
    expect(joinUpstream('https://api.example.com/v1', 'responses')).toBe('https://api.example.com/v1/responses');
  });

  it('auth headers follow the protocol; no key sends none', () => {
    expect(authHeadersFor('openai', KEY)).toEqual({ Authorization: `Bearer ${KEY}` });
    expect(authHeadersFor('openai-responses', KEY)).toEqual({ Authorization: `Bearer ${KEY}` });
    expect(authHeadersFor('anthropic', KEY)).toEqual({ 'x-api-key': KEY, 'anthropic-version': '2023-06-01' });
    expect(authHeadersFor('openai', undefined)).toEqual({});
  });

  it('only loopback hosts count as local; pasted endpoint tails are dropped', () => {
    expect(isLocalBaseUrl('http://localhost:11434/v1')).toBe(true);
    expect(isLocalBaseUrl('http://127.0.0.1:1234/v1')).toBe(true);
    expect(isLocalBaseUrl('https://api.example.com/v1')).toBe(false);
    expect(isLocalBaseUrl('http://192.168.1.5:11434')).toBe(false);
    expect(normalizeBaseUrl('https://api.example.com/v1/responses')).toBe('https://api.example.com/v1');
    expect(normalizeBaseUrl('https://api.anthropic.com/v1/messages')).toBe('https://api.anthropic.com/v1');
  });
});

describe('S25-K provider protocols: key proxy', () => {
  const servers: http.Server[] = [];
  const proxies: ModelProxy[] = [];
  afterEach(() => {
    for (const s of servers.splice(0)) s.close();
    for (const p of proxies.splice(0)) p.stop();
  });

  async function upstream(): Promise<{ base: string; seen: Array<{ url?: string; headers: http.IncomingHttpHeaders }> }> {
    const seen: Array<{ url?: string; headers: http.IncomingHttpHeaders }> = [];
    const server = http.createServer((req, res) => {
      seen.push({ url: req.url, headers: req.headers });
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    servers.push(server);
    return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, seen };
  }

  async function proxyFor(target: ProxyTarget): Promise<ModelProxy> {
    const proxy = new ModelProxy({ resolve: (id) => (id === 'demo' ? target : null) });
    proxies.push(proxy);
    await proxy.start();
    return proxy;
  }

  it('Anthropic: x-api-key and anthropic-version, no Bearer, /v1/messages once', async () => {
    const up = await upstream();
    const proxy = await proxyFor({ baseUrl: up.base, apiKey: KEY, protocol: 'anthropic' });
    const ep = proxy.endpointFor('demo', 'anthropic');
    const res = await fetch(`${ep.apiUrl}/${ep.basePath}`, { method: 'POST', body: '{}', headers: { 'x-api-key': 'goose-dummy' } });
    expect(res.status).toBe(200);
    expect(up.seen).toHaveLength(1);
    expect(up.seen[0].url).toBe('/v1/messages');
    expect(up.seen[0].headers['x-api-key']).toBe(KEY);
    expect(up.seen[0].headers['anthropic-version']).toBe('2023-06-01');
    expect(up.seen[0].headers.authorization).toBeUndefined();
  });

  it('OpenAI Responses: Bearer to /v1/responses', async () => {
    const up = await upstream();
    const proxy = await proxyFor({ baseUrl: up.base, apiKey: KEY, protocol: 'openai-responses' });
    const ep = proxy.endpointFor('demo', 'openai-responses');
    expect((await fetch(`${ep.apiUrl}/${ep.basePath}`, { method: 'POST', body: '{}' })).status).toBe(200);
    expect(up.seen[0].url).toBe('/v1/responses');
    expect(up.seen[0].headers.authorization).toBe(`Bearer ${KEY}`);
  });

  it('a local server without a key is forwarded with no auth header', async () => {
    const up = await upstream();
    const proxy = await proxyFor({ baseUrl: up.base, apiKey: '', noAuth: true });
    const ep = proxy.endpointFor('demo');
    const res = await fetch(`${ep.apiUrl}/${ep.basePath}`, { method: 'POST', body: '{}', headers: { authorization: 'Bearer goose' } });
    expect(res.status).toBe(200);
    expect(up.seen[0].url).toBe('/v1/chat/completions');
    expect(up.seen[0].headers.authorization).toBeUndefined();
    expect(up.seen[0].headers['x-api-key']).toBeUndefined();
  });

  it('a keyed provider with no key is still refused (401)', async () => {
    const up = await upstream();
    const proxy = await proxyFor({ baseUrl: up.base, apiKey: '' });
    const ep = proxy.endpointFor('demo');
    expect((await fetch(`${ep.apiUrl}/${ep.basePath}`, { method: 'POST', body: '{}' })).status).toBe(401);
    expect(up.seen).toEqual([]);
  });
});

describe('S25-K provider protocols: goose provider file', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  function provider(protocol: ModelProviderConfig['protocol']): ModelProviderConfig {
    return {
      id: 'model-demo',
      label: 'demo',
      type: protocol === 'anthropic' ? 'anthropic-compatible' : 'openai-compatible',
      protocol,
      authType: protocol === 'anthropic' ? 'api-key' : 'bearer',
      baseUrl: 'https://api.example.com/v1',
      apiKeyRef: 'vault:model-demo',
      models: ['m'],
      enabled: true,
    };
  }

  function write(protocol: ModelProviderConfig['protocol']) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-s25-prov-'));
    dirs.push(root);
    const basePath = `tok/p/model-demo/${proxyBasePath(protocol)}`;
    const out = writeProxiedProviderFile(root, provider(protocol), [], { apiUrl: 'http://127.0.0.1:5555', basePath });
    return { root, out, file: JSON.parse(fs.readFileSync(out.filePath, 'utf8')) };
  }

  it('anthropic engine with the proxy prefix in base_url; recap posts to the same /v1/messages', () => {
    const { root, out, file } = write('anthropic');
    expect(file.engine).toBe('anthropic');
    expect(file.base_url).toBe('http://127.0.0.1:5555/tok/p/model-demo');
    expect(file.base_path).toBeUndefined();
    expect(out).toMatchObject({ engine: 'anthropic', basePath: null });
    expect(resolveRecapTarget(root, out.gooseProviderName, 'm')).toEqual({
      engine: 'anthropic',
      url: 'http://127.0.0.1:5555/tok/p/model-demo/v1/messages',
      model: 'm',
    });
  });

  it('responses keeps the openai engine with a responses base_path; recap falls back to the heuristic', () => {
    const { root, out, file } = write('openai-responses');
    expect(file.engine).toBe('openai');
    expect(file.base_path).toBe('tok/p/model-demo/responses');
    expect(resolveRecapTarget(root, out.gooseProviderName, 'm')).toBeNull();
  });

  it('chat completions is unchanged', () => {
    const { file } = write('openai');
    expect(file.engine).toBe('openai');
    expect(file.base_url).toBe('http://127.0.0.1:5555');
    expect(file.base_path).toBe('tok/p/model-demo/chat/completions');
  });
});
