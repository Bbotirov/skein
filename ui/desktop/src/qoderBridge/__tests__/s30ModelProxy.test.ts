import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { ModelProxy, type ProxyTarget } from '../modelProxy';
import { listenOnLoopback } from '../../loopbackListen';

type Handler = (body: Record<string, unknown>, res: http.ServerResponse, req: http.IncomingMessage) => void;

const servers: http.Server[] = [];
const proxies: ModelProxy[] = [];

async function setup(
  handler: Handler,
  protocol: ProxyTarget['protocol'] = 'openai',
  extraOptions?: { streamIdleTimeoutMs?: number },
) {
  const efforts: Array<unknown> = [];
  const stages: unknown[][] = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
    });
    req.on('end', () => {
      const body = JSON.parse(raw) as Record<string, unknown>;
      efforts.push(body.reasoning_effort);
      handler(body, res, req);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => listenOnLoopback(server, resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const proxy = new ModelProxy({
    resolve: (id) => (id === 'p' ? { baseUrl: base, apiKey: 'sk-test', protocol } : null),
    resolveEffort: () => 'max',
    onModelRequest: (...args) => stages.push(args),
    ...extraOptions,
  });
  proxies.push(proxy);
  await proxy.start();
  const ep = proxy.endpointFor('p', protocol);
  const token = ep.basePath.split('/p/')[0];
  const send = (path = 'v1/chat/completions', provider = 'p') =>
    fetch(`${ep.apiUrl}/${token}/p/${provider}/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'agent-session-id': 's1' },
      body: JSON.stringify({ model: 'm', messages: [] }),
      signal: AbortSignal.timeout(4000),
    });
  return { efforts, send, stages };
}

const reply = (res: http.ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

afterEach(async () => {
  for (const p of proxies.splice(0)) p.stop();
  await Promise.all(
    servers.splice(0).map(
      (s) =>
        new Promise<void>((resolve) => {
          s.closeAllConnections();
          s.close(() => resolve());
        }),
    ),
  );
});

describe('S30 model proxy: effort scope', () => {
  it.each(['v1/messages', 'v1/responses', 'v1/embeddings'])('leaves %s bodies untouched', async (path) => {
    const up = await setup((_b, res) => reply(res, 200, { ok: true }));
    expect((await up.send(path)).status).toBe(200);
    expect(up.efforts).toEqual([undefined]);
  });

  it('still patches chat/completions', async () => {
    const up = await setup((_b, res) => reply(res, 200, { ok: true }));
    await up.send('v1/chat/completions');
    expect(up.efforts).toEqual(['max']);
  });
});

describe('S30 model proxy: effort fallback rules', () => {
  it.each([401, 403, 404, 429])('does not retry HTTP %i, it is not an effort rejection', async (status) => {
    const up = await setup((_b, res) => reply(res, status, { error: { message: 'no' } }));
    expect((await up.send()).status).toBe(status);
    expect(up.efforts).toEqual(['max']);
  });

  it('keeps the chosen effort after a request that failed at every level', async () => {
    let broken = true;
    const up = await setup((_b, res) => (broken ? reply(res, 400, { error: { message: 'bad' } }) : reply(res, 200, { ok: true })));
    expect((await up.send()).status).toBe(400);
    broken = false;
    up.efforts.length = 0;
    expect((await up.send()).status).toBe(200);
    expect(up.efforts).toEqual(['max']);
  });

  it('keeps the chosen effort when every level answers 200 with an error frame', async () => {
    let broken = true;
    const up = await setup((_b, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(broken ? 'data: {"error":{"message":"overloaded","code":400}}\n\n' : 'data: {"choices":[]}\n\n');
    });
    expect(await (await up.send()).text()).toContain('overloaded');
    broken = false;
    up.efforts.length = 0;
    await (await up.send()).text();
    expect(up.efforts).toEqual(['max']);
  });
});

describe('S30 model proxy: broken connections', () => {
  const cutMidStream: Handler = (_b, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: {"choices":[{"delta":{"content":"${'x'.repeat(100)}"}}]}\n\n`);
    setTimeout(() => res.socket?.destroy(), 50);
  };

  it.each(['v1/chat/completions', 'v1/messages'])('ends the client stream when upstream drops (%s)', async (path) => {
    const up = await setup(cutMidStream);
    const err = await (await up.send(path)).text().then(
      () => null,
      (e: Error) => e,
    );
    expect(err).not.toBeNull();
    expect(err?.name).not.toBe('TimeoutError');
  });

  it('answers a malformed provider segment with 404 and keeps serving', async () => {
    const up = await setup((_b, res) => reply(res, 200, { ok: true }));
    expect((await up.send('v1/chat/completions', '%E0%A4%A')).status).toBe(404);
    expect((await up.send()).status).toBe(200);
  });
});

it('reports only the session, sent byte count and HTTP status for latency tracking', async () => {
  const { send, stages } = await setup((_body, res) => reply(res, 200, { ok: true }));
  await (await send()).text();
  expect(stages).toEqual([['s1', expect.any(Number)], ['s1', stages[0][1], 200]]);
});

describe('DSML guard in ModelProxy', () => {
  const FW = '\uFF5C';

  it('blocks non-streaming JSON containing raw DSML without retrying effort', async () => {
    const up = await setup((_b, res) =>
      reply(res, 200, {
        choices: [{ message: { role: 'assistant', content: `Hi <${FW}DSML${FW}function_calls>` } }],
      }),
    );
    const r = await up.send();
    expect(r.status).toBe(502);
    const body = (await r.json()) as { error?: { type?: string } };
    expect(body.error?.type).toBe('skein_invalid_model_output');
    expect(up.efforts).toEqual(['max']);
  });

  it('blocks SSE responses with split DSML tags and emits an error event', async () => {
    const up = await setup((_b, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(
        `data: ${JSON.stringify({
          id: '1',
          choices: [{ index: 0, delta: { reasoning_content: 'thinking' }, finish_reason: null }],
        })}\n\n`,
      );
      res.write(
        `data: ${JSON.stringify({
          id: '1',
          choices: [{ index: 0, delta: { content: 'Привет ' }, finish_reason: null }],
        })}\n\n`,
      );
      res.write(
        `data: ${JSON.stringify({
          id: '1',
          choices: [{ index: 0, delta: { content: `<${FW}DS` }, finish_reason: null }],
        })}\n\n`,
      );
      res.write(
        `data: ${JSON.stringify({
          id: '1',
          choices: [{ index: 0, delta: { content: `ML${FW}function_calls>` }, finish_reason: null }],
        })}\n\n`,
      );
      res.end('data: [DONE]\n\n');
    });
    const text = await (await up.send()).text();
    expect(text).toContain('thinking');
    expect(text).toContain('Привет ');
    expect(text).not.toContain('function_calls');
    expect(text).not.toContain(`${FW}DSML`);
    expect(text).toContain('event: error');
    expect(text).toContain('skein_invalid_model_output');
    expect(up.efforts).toEqual(['max']);
  });
});

describe('Upstream idle timeout watchdog', () => {
  it('returns 504 quickly when provider hangs before sending headers', async () => {
    const up = await setup(
      (_b, res) => {
        const timer = setTimeout(() => {
          if (!res.writableEnded) reply(res, 200, { ok: true });
        }, 1500);
        res.once('close', () => clearTimeout(timer));
      },
      'openai',
      { streamIdleTimeoutMs: 150 },
    );
    const t0 = Date.now();
    const r = await up.send();
    const elapsed = Date.now() - t0;
    expect(r.status).toBe(504);
    expect(elapsed).toBeLessThan(1000);
    const body = (await r.json()) as { error?: { type?: string } };
    expect(body.error?.type).toBe('skein_upstream_idle_timeout');
    expect(up.efforts).toEqual(['max']);
  });

  it('emits an SSE error event and closes when provider goes silent mid-stream', async () => {
    const up = await setup(
      (_b, res) => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write(`data: ${JSON.stringify({ id: '1', choices: [{ index: 0, delta: { content: 'Привет ' }, finish_reason: null }] })}\n\n`);
        const timer = setTimeout(() => {
          if (!res.writableEnded) res.end();
        }, 1500);
        res.once('close', () => clearTimeout(timer));
      },
      'openai',
      { streamIdleTimeoutMs: 150 },
    );
    const t0 = Date.now();
    const text = await (await up.send()).text();
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeLessThan(1000);
    expect(text).toContain('Привет ');
    expect(text).toContain('event: error');
    expect(text).toContain('skein_upstream_idle_timeout');
  });

  it('applies idle timeout watchdog on non-chat/completions paths without resolveEffort', async () => {
    const server = http.createServer((_req, res) => {
      const timer = setTimeout(() => {
        if (!res.writableEnded) reply(res, 200, { ok: true });
      }, 1500);
      res.once('close', () => clearTimeout(timer));
    });
    servers.push(server);
    await new Promise<void>((resolve) => listenOnLoopback(server, resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const proxy = new ModelProxy({
      resolve: (id) => (id === 'p' ? { baseUrl: base, apiKey: 'sk-test', protocol: 'openai' } : null),
      streamIdleTimeoutMs: 150,
    });
    proxies.push(proxy);
    await proxy.start();
    const ep = proxy.endpointFor('p', 'openai');
    const token = ep.basePath.split('/p/')[0];
    const t0 = Date.now();
    const r = await fetch(`${ep.apiUrl}/${token}/p/p/v1/responses`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'm', input: 'hi' }),
      signal: AbortSignal.timeout(4000),
    });
    const elapsed = Date.now() - t0;
    expect(r.status).toBe(504);
    expect(elapsed).toBeLessThan(1000);
    const body = (await r.json()) as { error?: { type?: string } };
    expect(body.error?.type).toBe('skein_upstream_idle_timeout');
  });

  it('resets the timer on every incoming chunk so active streams complete', async () => {
    const up = await setup(
      (_b, res) => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        let n = 0;
        const iv = setInterval(() => {
          n += 1;
          res.write(`data: ${JSON.stringify({ id: '1', choices: [{ index: 0, delta: { content: `c${n} ` }, finish_reason: null }] })}\n\n`);
          if (n === 5) {
            clearInterval(iv);
            res.end('data: [DONE]\n\n');
          }
        }, 60);
        res.once('close', () => clearInterval(iv));
      },
      'openai',
      { streamIdleTimeoutMs: 150 },
    );
    const text = await (await up.send()).text();
    expect(text).toContain('c5 ');
    expect(text).not.toContain('skein_upstream_idle_timeout');
  });

  it('SK-QA-008: times out when provider sends only SSE : keepalive comments forever', async () => {
    const up = await setup(
      (_b, res) => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write(': keepalive\n\n');
        const iv = setInterval(() => {
          if (!res.writableEnded) res.write(': keepalive\n\n');
        }, 50);
        res.once('close', () => clearInterval(iv));
      },
      'openai',
      { streamIdleTimeoutMs: 180 },
    );
    const t0 = Date.now();
    const r = await up.send();
    const text = await r.text();
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeLessThan(1200);
    expect(r.status).toBe(504);
    expect(text).toContain('skein_upstream_idle_timeout');
  });

  it('SK-QA-008: times out when provider sends only empty delta: {} SSE frames forever', async () => {
    const up = await setup(
      (_b, res) => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const empty = `data: ${JSON.stringify({ id: '1', choices: [{ index: 0, delta: {}, finish_reason: null }] })}\n\n`;
        res.write(empty);
        const iv = setInterval(() => {
          if (!res.writableEnded) res.write(empty);
        }, 50);
        res.once('close', () => clearInterval(iv));
      },
      'openai',
      { streamIdleTimeoutMs: 180 },
    );
    const t0 = Date.now();
    const r = await up.send();
    const text = await r.text();
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeLessThan(1200);
    expect(r.status).toBe(200);
    expect(text).toContain('event: error');
    expect(text).toContain('skein_upstream_idle_timeout');
  });

  it('SK-QA-014: decodes split multi-byte UTF-8 fullwidth bar inside DSML SSE chunks', async () => {
    const up = await setup(
      (_b, res) => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const payload = Buffer.from(
          `data: ${JSON.stringify({ id: '1', choices: [{ index: 0, delta: { content: 'Привет <\uFF5CDSML\uFF5Cfunction_calls>' }, finish_reason: null }] })}\n\ndata: [DONE]\n\n`,
          'utf8',
        );
        const barIdx = payload.indexOf(Buffer.from('\uFF5C', 'utf8'));
        res.write(payload.subarray(0, barIdx + 1));
        setTimeout(() => {
          res.end(payload.subarray(barIdx + 1));
        }, 20);
      },
      'openai',
      { streamIdleTimeoutMs: 500 },
    );
    const text = await (await up.send()).text();
    expect(text).toContain('event: error');
    expect(text).toContain('skein_invalid_model_output');
  });
});
