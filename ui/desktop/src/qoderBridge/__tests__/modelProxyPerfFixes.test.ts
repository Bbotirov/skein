// @vitest-environment node
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { ModelProxy, applyEffortToChatBody, type ProxyTarget } from '../modelProxy';
import * as mp from '../modelProxy';
import { compactSkillsInBody } from '../skillCatalogue';
import type { ThinkingEffort } from '../../shared/settings';

const servers: http.Server[] = [];
const proxies: ModelProxy[] = [];

afterEach(async () => {
  for (const p of proxies.splice(0)) p.stop();
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve()))));
});

async function startUpstream(handler: (body: Record<string, unknown> | null, raw: string, res: http.ServerResponse, req: http.IncomingMessage) => void) {
  const recorded: Array<{ body: Record<string, unknown> | null; raw: string; headers: http.IncomingHttpHeaders; path: string }> = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      let parsed: Record<string, unknown> | null;
      try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = null; }
      recorded.push({ body: parsed, raw, headers: { ...req.headers }, path: req.url || '' });
      handler(parsed, raw, res, req);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return { base: `http://127.0.0.1:${port}/inference/go`, recorded };
}

describe('ModelProxy performance and correctness fixes', () => {
  it('binds x-opencode-session to the requesting agent-session-id, stable per session', async () => {
    const up = await startUpstream((_b, _raw, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    const targets: Record<string, ProxyTarget> = { p: { baseUrl: up.base, apiKey: 'sk-test', protocol: 'openai' } };
    const proxy = new ModelProxy({
      resolve: (id) => targets[id] ?? null,
      allowLoopbackOpenCodeGo: true,
      getOpenCodeSessionId: (sid?: string) => (sid ? `ses_for_${sid}` : 'ses_default'),
      resolveEffort: () => 'max',
    });
    proxies.push(proxy);
    await proxy.start();
    const ep = proxy.endpointFor('p', 'openai');
    for (const sid of ['sessA', 'sessB', 'sessA']) {
      const r = await fetch(`${ep.apiUrl}/${ep.basePath}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'agent-session-id': sid },
        body: JSON.stringify({ model: 'deepseek-v4.1-flash', messages: [{ role: 'user', content: 'hi' }] }),
      });
      expect(r.status).toBe(200);
    }
    const hdrs = up.recorded.map((r) => r.headers['x-opencode-session']);
    expect(hdrs[0]).toBe('ses_for_sessA');
    expect(hdrs[1]).toBe('ses_for_sessB');
    expect(hdrs[2]).toBe('ses_for_sessA');
  });

  it('never strips Desktop tools through prompt-specific textOnly rewriting', async () => {
    const up = await startUpstream((_b, _raw, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: 'hi' } }], usage: { prompt_tokens: 10, completion_tokens: 2 } }));
    });
    const targets: Record<string, ProxyTarget> = { p: { baseUrl: up.base, apiKey: 'sk-test', protocol: 'openai' } };
    const proxy = new ModelProxy({
      resolve: (id) => targets[id] ?? null,
      allowLoopbackOpenCodeGo: true,
      conversationPrompt: () => 'Привет',
      resolveEffort: () => 'max',
    });
    proxies.push(proxy);
    await proxy.start();
    const ep = proxy.endpointFor('p', 'openai');
    const r = await fetch(`${ep.apiUrl}/${ep.basePath}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'agent-session-id': 'sessA' },
      body: JSON.stringify({
        model: 'deepseek-v4.1-flash',
        stream: true,
        messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'Привет' }],
        tools: [{ type: 'function', function: { name: 'shell', parameters: { type: 'object' } } }],
        tool_choice: 'auto',
      }),
    });
    expect(r.status).toBe(200);
    const sent = up.recorded[0].body as Record<string, unknown>;
    expect(Array.isArray(sent.tools)).toBe(true);
    expect((sent.tools as unknown[]).length).toBe(1);
    expect(sent.tool_choice).toBe('auto');
  });

  it('max effort never falls back to omitting reasoning_effort (at most max -> high on refusal)', async () => {
    const up = await startUpstream((b, _raw, res) => {
      const eff = b?.reasoning_effort;
      if (eff === 'max' || eff === 'high') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'effort rejected' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, effort: eff ?? null }));
    });
    const targets: Record<string, ProxyTarget> = { p: { baseUrl: up.base, apiKey: 'sk-test', protocol: 'openai' } };
    const proxy = new ModelProxy({
      resolve: (id) => targets[id] ?? null,
      allowLoopbackOpenCodeGo: true,
      resolveEffort: () => 'max' as ThinkingEffort,
    });
    proxies.push(proxy);
    await proxy.start();
    const ep = proxy.endpointFor('p', 'openai');
    const r = await fetch(`${ep.apiUrl}/${ep.basePath}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'agent-session-id': 'sessA' },
      body: JSON.stringify({ model: 'deepseek-v4.1-flash', messages: [{ role: 'user', content: 'hi' }] }),
    });
    expect(r.status).toBe(400);
    expect(up.recorded.length).toBeGreaterThanOrEqual(2);
    for (const rec of up.recorded) {
      expect(rec.body?.reasoning_effort).toBeDefined();
      expect(['max', 'high']).toContain(rec.body?.reasoning_effort);
    }
  });

  it('prepareOpenAiChatBody combines skills compaction and effort patch into one pass with identical wire JSON', () => {
    const mod = mp as unknown as {
      prepareOpenAiChatBody?: (raw: string, opts: { effort?: ThinkingEffort | null; browserOnly?: boolean }) => { body: string; changed: boolean; skillsCompacted: boolean };
    };
    expect(typeof mod.prepareOpenAiChatBody).toBe('function');
    const skillsBlock = '# Skills\n' + Array.from({ length: 50 }, (_, i) => `- skill-${i}: ${'Long description of what this skill does and when to use it. '.repeat(4)}`).join('\n') + '\n# Other\nbody\n';
    const raw = JSON.stringify({
      model: 'deepseek-v4.1-flash',
      messages: [{ role: 'system', content: skillsBlock }, { role: 'user', content: 'hello' }],
      tools: [{ type: 'function', function: { name: 'shell' } }],
      reasoning_effort: 'off',
    });
    const out = mod.prepareOpenAiChatBody!(raw, { effort: 'max', browserOnly: false });
    expect(out.skillsCompacted).toBe(true);
    expect(out.changed).toBe(true);
    const s1 = compactSkillsInBody(raw, false) ?? raw;
    const expected = applyEffortToChatBody(s1, 'max') ?? s1;
    expect(JSON.parse(out.body)).toEqual(JSON.parse(expected));
    expect(JSON.parse(out.body).reasoning_effort).toBe('max');

    // Already patched & no skills section -> returns original string untouched
    const simple = JSON.stringify({ model: 'm', messages: [{ role: 'user', content: 'a' }], reasoning_effort: 'max' });
    const same = mod.prepareOpenAiChatBody!(simple, { effort: 'max', browserOnly: false });
    expect(same.changed).toBe(false);
    expect(same.body).toBe(simple);
  });

  it('when remembered high later fails, retries max once and clears stale high memory on success (never omits effort)', async () => {
    let highBroken = false;
    let rejectMax = true;
    const up2 = await startUpstream((b, _raw, res) => {
      const eff = b?.reasoning_effort;
      if ((rejectMax && eff === 'max') || (highBroken && eff === 'high')) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'effort rejected' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, effort: eff ?? null }));
    });
    const targets: Record<string, ProxyTarget> = { p: { baseUrl: up2.base, apiKey: 'sk-test', protocol: 'openai' } };
    const proxy = new ModelProxy({ resolve: (id) => targets[id] ?? null, allowLoopbackOpenCodeGo: true, resolveEffort: () => 'max' });
    proxies.push(proxy);
    await proxy.start();
    const ep = proxy.endpointFor('p', 'openai');
    const send = () => fetch(`${ep.apiUrl}/${ep.basePath}`, { method: 'POST', headers: { 'content-type': 'application/json', 'agent-session-id': 'sA' }, body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: 'hi' }] }) });
    const r1 = await send();
    expect(r1.status).toBe(200); // max rejected -> high succeeded -> remembers high
    expect((await r1.json()).effort).toBe('high');

    // Now max would succeed again and high breaks: next request tries high then max, and subsequent request starts with max
    rejectMax = false;
    highBroken = true;
    const r2 = await send();
    expect(r2.status).toBe(200);
    expect((await r2.json()).effort).toBe('max');

    highBroken = false;
    const beforeCount = up2.recorded.length;
    const r3 = await send();
    expect(r3.status).toBe(200);
    expect((await r3.json()).effort).toBe('max');
    expect(up2.recorded.length).toBe(beforeCount + 1); // went straight to max without stale high first attempt
    for (const rec of up2.recorded) expect(['max', 'high']).toContain(rec.body?.reasoning_effort);
  });
});
