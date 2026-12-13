import { describe, expect, it, vi } from 'vitest';
import { EngineSupervisor, statusUrlFromAcpUrl, type SupervisedBackend } from './engineSupervisor';
import { GooseServeLeaseRegistry } from './gooseServeLeaseRegistry';

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

class FakeBackend implements SupervisedBackend {
  exited = false;
  killed = false;
  private exitCbs: Array<() => void> = [];
  constructor(readonly acpUrl: string) {}
  hasExited = () => this.exited;
  onExit = (cb: () => void) => {
    this.exitCbs.push(cb);
  };
  cleanup = async () => {
    this.killed = true;
    this.exited = true;
  };
  crash() {
    this.exited = true;
    for (const cb of this.exitCbs.splice(0)) cb();
  }
}

const flush = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

describe('statusUrlFromAcpUrl', () => {
  it('maps the ACP websocket to the HTTP status endpoint', () => {
    expect(statusUrlFromAcpUrl('ws://127.0.0.1:4567/acp')).toBe('http://127.0.0.1:4567/status');
    expect(statusUrlFromAcpUrl('wss://host:9/acp?x=1')).toBe('https://host:9/status');
  });
});

describe('EngineSupervisor', () => {
  it('restarts a crashed backend and hands the new one over', async () => {
    let port = 1;
    const started: FakeBackend[] = [];
    const onRestarted = vi.fn();
    const sup = new EngineSupervisor<FakeBackend>({
      start: async () => {
        const b = new FakeBackend(`ws://127.0.0.1:${(port += 1)}/acp`);
        started.push(b);
        return b;
      },
      probe: async () => true,
      onRestarted,
      isStopping: () => false,
      logger,
      backoffMs: [0],
      healthIntervalMs: 0,
    });
    const first = new FakeBackend('ws://127.0.0.1:1/acp');
    sup.watch(first);
    first.crash();
    await flush();
    expect(started).toHaveLength(1);
    expect(onRestarted).toHaveBeenCalledWith(started[0], first);
    expect(sup.snapshot()).toMatchObject({ state: 'running', restarts: 1 });

    started[0].crash();
    await flush();
    expect(started).toHaveLength(2);
    expect(sup.snapshot().restarts).toBe(2);
  });

  it('does not restart while the app is quitting', async () => {
    const start = vi.fn();
    const sup = new EngineSupervisor<FakeBackend>({
      start,
      probe: async () => true,
      onRestarted: vi.fn(),
      isStopping: () => true,
      logger,
      backoffMs: [0],
      healthIntervalMs: 0,
    });
    const first = new FakeBackend('ws://127.0.0.1:1/acp');
    sup.watch(first);
    first.crash();
    await flush();
    expect(start).not.toHaveBeenCalled();
  });

  it('kills and replaces a backend that stops answering /status', async () => {
    let healthy = false;
    const start = vi.fn(async () => new FakeBackend('ws://127.0.0.1:2/acp'));
    const sup = new EngineSupervisor<FakeBackend>({
      start,
      probe: async () => healthy,
      onRestarted: vi.fn(),
      isStopping: () => false,
      logger,
      backoffMs: [0],
      healthIntervalMs: 0,
      healthFailuresBeforeRestart: 2,
    });
    const hung = new FakeBackend('ws://127.0.0.1:1/acp');
    sup.watch(hung);
    await sup.probeOnce();
    expect(start).not.toHaveBeenCalled();
    await sup.probeOnce();
    await flush();
    expect(hung.killed).toBe(true);
    expect(start).toHaveBeenCalledTimes(1);
    healthy = true;
  });

  it('gives up after the restart budget and reports down', async () => {
    let now = 0;
    const sup = new EngineSupervisor<FakeBackend>({
      start: async () => {
        throw new Error('port in use');
      },
      probe: async () => true,
      onRestarted: vi.fn(),
      isStopping: () => false,
      logger,
      backoffMs: [0],
      maxRestarts: 3,
      healthIntervalMs: 0,
      now: () => (now += 1),
    });
    const first = new FakeBackend('ws://127.0.0.1:1/acp');
    sup.watch(first);
    first.crash();
    await flush();
    await flush();
    const snap = sup.snapshot();
    expect(snap.state).toBe('down');
    expect(snap.lastError).toContain('port in use');
    expect(snap.lastError).toContain('restart limit');
  });

  it('manual restart replaces a healthy backend', async () => {
    const next = new FakeBackend('ws://127.0.0.1:9/acp');
    const onRestarted = vi.fn();
    const sup = new EngineSupervisor<FakeBackend>({
      start: async () => next,
      probe: async () => true,
      onRestarted,
      isStopping: () => false,
      logger,
      backoffMs: [5000],
      healthIntervalMs: 0,
    });
    const first = new FakeBackend('ws://127.0.0.1:1/acp');
    sup.watch(first);
    await sup.restartNow();
    expect(first.killed).toBe(true);
    expect(onRestarted).toHaveBeenCalledWith(next, first);
  });
});

describe('GooseServeLeaseRegistry.replaceLease', () => {
  it('moves every window to the restarted backend', () => {
    const reg = new GooseServeLeaseRegistry(logger);
    const a = reg.createExternal('ws://a/acp', 's');
    const b = reg.createExternal('ws://b/acp', 's');
    reg.attachWindow(1, a);
    reg.attachWindow(2, a);
    reg.replaceLease(a, b);
    expect(reg.getAcpUrl(1)).toBe('ws://b/acp');
    expect(reg.getAcpUrl(2)).toBe('ws://b/acp');
    expect(a.cleanedUp).toBe(true);
    expect([...b.windowIds]).toEqual([1, 2]);
  });
});
