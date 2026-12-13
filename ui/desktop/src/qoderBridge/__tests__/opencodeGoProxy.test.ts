import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { isOpenCodeGoUrl, resolveOpenCodeGoPath } from '../../shared/opencodeGo';
import { joinUpstream, ModelProxy, type ProxyTarget } from '../modelProxy';

interface RecordedReq {
  path: string;
  headers: http.IncomingHttpHeaders;
}

const servers: http.Server[] = [];
const proxies: ModelProxy[] = [];

async function startRecorderServer(): Promise<{ base: string; recorded: RecordedReq[] }> {
  const recorded: RecordedReq[] = [];
  const server = http.createServer((req, res) => {
    recorded.push({ path: req.url ?? '', headers: { ...req.headers } });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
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

describe('OpenCode Go provider routing and proxy x-opencode-session', () => {
  it('matches only opencode.ai/inference/go/* (and loopback /inference/go/* only when E2E flag enabled)', () => {
    expect(isOpenCodeGoUrl(new URL('https://opencode.ai/inference/go/openai/v1/chat/completions'))).toBe(true);
    expect(isOpenCodeGoUrl(new URL('https://opencode.ai/inference/go/anthropic/v1/messages'))).toBe(true);
    expect(isOpenCodeGoUrl(new URL('https://opencode.ai/v1/chat/completions'))).toBe(false);
    expect(isOpenCodeGoUrl(new URL('https://api.openai.com/v1/chat/completions'))).toBe(false);
    expect(isOpenCodeGoUrl(new URL('https://evil-opencode.ai/inference/go/openai/v1/models'))).toBe(false);
    expect(isOpenCodeGoUrl(new URL('http://127.0.0.1:4000/inference/go/openai/v1/models'))).toBe(false);
    expect(
      isOpenCodeGoUrl(new URL('http://127.0.0.1:4000/inference/go/openai/v1/models'), {
        allowLoopbackE2E: true,
      }),
    ).toBe(true);
  });

  it('maps OpenAI Chat Completions, Responses, and Anthropic Messages below /inference/go', () => {
    const base = 'https://opencode.ai/inference/go';
    expect(resolveOpenCodeGoPath(base, 'chat/completions')).toBe('openai/v1/chat/completions');
    expect(joinUpstream(base, 'chat/completions')).toBe(
      'https://opencode.ai/inference/go/openai/v1/chat/completions',
    );
    expect(joinUpstream(base, 'responses')).toBe(
      'https://opencode.ai/inference/go/openai/v1/responses',
    );
    expect(joinUpstream(base, 'v1/messages')).toBe(
      'https://opencode.ai/inference/go/anthropic/v1/messages',
    );
    expect(joinUpstream(base, 'models')).toBe('https://opencode.ai/inference/go/openai/v1/models');
    expect(joinUpstream('https://api.openai.com/v1', 'chat/completions')).toBe(
      'https://api.openai.com/v1/chat/completions',
    );
  });

  it('injects stable x-opencode-session per task, rotates across tasks, and never leaks to other providers', async () => {
    const up = await startRecorderServer();
    let currentTask = 'task-1';
    const sessionByTask: Record<string, string> = {
      'task-1': 'ses_taskone_1111',
      'task-2': 'ses_tasktwo_2222',
    };
    const targets: Record<string, ProxyTarget> = {
      oc_openai: {
        baseUrl: `${up.base}/inference/go`,
        apiKey: 'oc_sk_test_key',
        protocol: 'openai',
      },
      oc_anthro: {
        baseUrl: `${up.base}/inference/go`,
        apiKey: 'oc_sk_test_key',
        protocol: 'anthropic',
      },
      other_provider: {
        baseUrl: `${up.base}/other/v1`,
        apiKey: 'sk_other_key',
        protocol: 'openai',
      },
    };
    const proxy = new ModelProxy({
      resolve: (id) => targets[id] ?? null,
      getOpenCodeSessionId: () => sessionByTask[currentTask],
      allowLoopbackOpenCodeGo: true,
    });
    proxies.push(proxy);
    await proxy.start();

    const epOpenai = proxy.endpointFor('oc_openai', 'openai');
    const epAnthro = proxy.endpointFor('oc_anthro', 'anthropic');
    const epOther = proxy.endpointFor('other_provider', 'openai');

    // Task 1: OpenAI + Anthropic get same ses_taskone_1111
    await fetch(`${epOpenai.apiUrl}/${epOpenai.basePath}`, {
      method: 'POST',
      body: '{}',
    });
    await fetch(`${epAnthro.apiUrl}/${epAnthro.basePath}`, {
      method: 'POST',
      body: '{}',
    });

    // Task 2: rotated to ses_tasktwo_2222
    currentTask = 'task-2';
    await fetch(`${epOpenai.apiUrl}/${epOpenai.basePath}`, {
      method: 'POST',
      body: '{}',
    });

    // Non-OpenCode provider: NO x-opencode-session even if caller tried sending a spoofed header
    await fetch(`${epOther.apiUrl}/${epOther.basePath}`, {
      method: 'POST',
      headers: { 'x-opencode-session': 'ses_spoofed' },
      body: '{}',
    });

    expect(up.recorded).toHaveLength(4);
    expect(up.recorded[0].path).toBe('/inference/go/openai/v1/chat/completions');
    expect(up.recorded[0].headers['x-opencode-session']).toBe('ses_taskone_1111');
    expect(up.recorded[0].headers.authorization).toBe('Bearer oc_sk_test_key');

    expect(up.recorded[1].path).toBe('/inference/go/anthropic/v1/messages');
    expect(up.recorded[1].headers['x-opencode-session']).toBe('ses_taskone_1111');
    expect(up.recorded[1].headers['x-api-key']).toBe('oc_sk_test_key');

    expect(up.recorded[2].headers['x-opencode-session']).toBe('ses_tasktwo_2222');

    expect(up.recorded[3].path).toBe('/other/v1/chat/completions');
    expect(up.recorded[3].headers['x-opencode-session']).toBeUndefined();
  });
});
