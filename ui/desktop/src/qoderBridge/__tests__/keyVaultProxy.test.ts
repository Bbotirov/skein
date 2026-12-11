import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { KeyVault, type VaultCipher } from '../keyVault';
import { ModelProxy } from '../modelProxy';

const KEY = 'sk-test-0123456789abcdef';

function fakeCipher(available = true): VaultCipher {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (s) => Buffer.from([...Buffer.from(s, 'utf8')].map((b) => b ^ 0x5a)),
    decryptString: (b) => Buffer.from([...b].map((x) => x ^ 0x5a)).toString('utf8'),
  };
}

const tmpDirs: string[] = [];
function tmpFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-vault-'));
  tmpDirs.push(dir);
  return path.join(dir, 'key-vault.json');
}

afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('KeyVault', () => {
  it('stores only ciphertext and reads it back after reload', () => {
    const file = tmpFile();
    const vault = new KeyVault(file, fakeCipher());
    vault.set('demo', KEY);
    const raw = fs.readFileSync(file, 'utf8');
    expect(raw).not.toContain(KEY);
    expect(raw.charCodeAt(0)).not.toBe(0xfeff);
    expect(new KeyVault(file, fakeCipher()).get('demo')).toBe(KEY);
  });

  it('delete removes the key from disk', () => {
    const file = tmpFile();
    const vault = new KeyVault(file, fakeCipher());
    vault.set('a', KEY);
    vault.set('b', `${KEY}b`);
    expect(vault.delete('a')).toBe(true);
    expect(vault.delete('a')).toBe(false);
    const reloaded = new KeyVault(file, fakeCipher());
    expect(reloaded.has('a')).toBe(false);
    expect(reloaded.ids()).toEqual(['b']);
  });

  it('refuses to save when OS encryption is unavailable', () => {
    const file = tmpFile();
    const vault = new KeyVault(file, fakeCipher(false));
    expect(() => vault.set('demo', KEY)).toThrow(/not available/);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('survives a corrupt file', () => {
    const file = tmpFile();
    fs.writeFileSync(file, '{oops');
    const vault = new KeyVault(file, fakeCipher());
    expect(vault.ids()).toEqual([]);
    vault.set('x', KEY);
    expect(vault.get('x')).toBe(KEY);
  });
});

describe('ModelProxy', () => {
  const servers: http.Server[] = [];
  const proxies: ModelProxy[] = [];
  afterEach(() => {
    for (const s of servers.splice(0)) s.close();
    for (const p of proxies.splice(0)) p.stop();
  });

  async function upstream(): Promise<{ base: string; seen: Array<{ url?: string; auth?: string }> }> {
    const seen: Array<{ url?: string; auth?: string }> = [];
    const server = http.createServer((req, res) => {
      seen.push({ url: req.url, auth: req.headers.authorization });
      if (req.headers.authorization !== `Bearer ${KEY}`) {
        res.writeHead(401).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: one\n\n');
      setTimeout(() => res.end('data: [DONE]\n\n'), 20);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    servers.push(server);
    return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, seen };
  }

  async function call(url: string, auth?: string): Promise<{ status: number; body: string }> {
    const res = await fetch(url, { method: 'POST', body: '{}', headers: auth ? { authorization: auth } : {} });
    return { status: res.status, body: await res.text() };
  }

  it('adds the vault key, rewrites the path and streams the answer', async () => {
    const up = await upstream();
    const proxy = new ModelProxy({ resolve: (id) => (id === 'demo' ? { baseUrl: up.base, apiKey: KEY } : null) });
    proxies.push(proxy);
    await proxy.start();
    const ep = proxy.endpointFor('demo');
    const res = await call(`${ep.apiUrl}/${ep.basePath}`, 'Bearer from-goose-should-be-dropped');
    expect(res.status).toBe(200);
    expect(res.body).toContain('data: one');
    expect(res.body).toContain('[DONE]');
    expect(up.seen).toEqual([{ url: '/v1/chat/completions', auth: `Bearer ${KEY}` }]);
  });

  it('rejects requests without the run token and unknown providers, never echoing keys', async () => {
    const up = await upstream();
    const proxy = new ModelProxy({ resolve: (id) => (id === 'demo' ? { baseUrl: up.base, apiKey: KEY } : null) });
    proxies.push(proxy);
    await proxy.start();
    const ep = proxy.endpointFor('demo');
    const noToken = await call(`${ep.apiUrl}/p/demo/chat/completions`);
    expect(noToken.status).toBe(404);
    const unknown = await call(`${ep.apiUrl}/${ep.basePath.replace('/demo/', '/other/')}`);
    expect(unknown.status).toBe(404);
    expect(unknown.body).not.toContain(KEY);
    expect(up.seen).toEqual([]);
  });

  it('reports a missing key and an unreachable host as JSON errors', async () => {
    const proxy = new ModelProxy({
      resolve: (id) =>
        id === 'nokey' ? { baseUrl: 'http://127.0.0.1:9/v1', apiKey: '' } : { baseUrl: 'http://127.0.0.1:9/v1', apiKey: KEY },
    });
    proxies.push(proxy);
    await proxy.start();
    const missing = await call(`${proxy.endpointFor('nokey').apiUrl}/${proxy.endpointFor('nokey').basePath}`);
    expect(missing.status).toBe(401);
    const down = await call(`${proxy.endpointFor('down').apiUrl}/${proxy.endpointFor('down').basePath}`);
    expect(down.status).toBe(502);
    expect(down.body).not.toContain(KEY);
  });
});
