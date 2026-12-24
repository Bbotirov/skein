// @vitest-environment node
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import * as rh from '../recapHost';

const servers: http.Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve()))));
});

describe('recap request cancellation and concurrency gate', () => {
  it('requestModelRecap honors external AbortSignal so superseded recaps stop immediately', async () => {
    const server = http.createServer((_req, res) => {
      setTimeout(() => {
        if (res.writableEnded) return;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: 'Line one\nLine two' } }] }));
      }, 2000);
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;

    const fn = rh.requestModelRecap as unknown as (
      target: { engine: 'openai'; url: string; model: string },
      input: { userGoal: string; assistantText: string; changedFiles: string[]; tools: string[]; status: 'done' },
      timeoutMs?: number,
      fetchImpl?: typeof fetch,
      signal?: AbortSignal,
    ) => Promise<string[]>;

    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 50);
    const t0 = performance.now();
    let rejected = false;
    try {
      await fn(
        { engine: 'openai', url: `http://127.0.0.1:${port}/v1/chat/completions`, model: 'm' },
        { userGoal: 'g', assistantText: 'a', changedFiles: [], tools: [], status: 'done' },
        10000,
        fetch,
        ctrl.signal,
      );
    } catch {
      rejected = true;
    }
    const elapsed = performance.now() - t0;
    expect(rejected).toBe(true);
    expect(elapsed).toBeLessThan(800);
  });

  it('RecapCoordinator keeps at most one model recap in flight and cancels on new user turn', () => {
    const mod = rh as unknown as {
      RecapCoordinator?: new () => {
        start: (sessionId: string) => { signal: AbortSignal; controller: AbortController };
        cancelAll: () => void;
        finish: (sessionId: string, controller: AbortController) => void;
        activeCount: () => number;
      };
    };
    expect(typeof mod.RecapCoordinator).toBe('function');
    const c = new mod.RecapCoordinator!();
    const a = c.start('s1');
    expect(a.signal.aborted).toBe(false);
    const b = c.start('s2');
    expect(a.signal.aborted).toBe(true); // previous recap aborted when new recap starts
    expect(b.signal.aborted).toBe(false);
    expect(c.activeCount()).toBe(1);
    // Stale finish does not clear newer controller
    c.finish('s1', a.controller);
    expect(c.activeCount()).toBe(1);
    c.finish('s2', b.controller);
    expect(c.activeCount()).toBe(0);

    const d = c.start('s3');
    expect(d.signal.aborted).toBe(false);
    c.cancelAll();
    expect(d.signal.aborted).toBe(true);
    expect(c.activeCount()).toBe(0);
  });
});
