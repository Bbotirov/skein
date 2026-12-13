import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AutomationsHost, type AutomationRunner } from '../automationsHost';
import { describeCron, nextCronRun, parseCron } from '../cron';

describe('qoderBridge/cron', () => {
  it('computes next runs for every-minute, interval, daily, weekly and lists', () => {
    const base = new Date(2026, 11, 10, 10, 7, 30);
    expect(nextCronRun('* * * * *', base)).toEqual(new Date(2026, 11, 10, 10, 8, 0));
    expect(nextCronRun('*/15 * * * *', base)).toEqual(new Date(2026, 11, 10, 10, 15, 0));
    expect(nextCronRun('0 9 * * *', base)).toEqual(new Date(2026, 11, 11, 9, 0, 0));
    expect(nextCronRun('30 8 * * 1', base)).toEqual(new Date(2026, 11, 14, 8, 30, 0));
    expect(nextCronRun('0 0 1 1 *', base)).toEqual(new Date(2027, 0, 1, 0, 0, 0));
    expect(nextCronRun('5,10 10 * * *', base)).toEqual(new Date(2026, 11, 10, 10, 10, 0));
    expect(nextCronRun('@hourly', base)).toEqual(new Date(2026, 11, 10, 11, 0, 0));
    expect(nextCronRun('0 12 * * 7', base)?.getDay()).toBe(0);
  });

  it('rejects malformed expressions and describes common ones', () => {
    expect(() => parseCron('* * *')).toThrow(/5 fields/);
    expect(() => parseCron('61 * * * *')).toThrow(/out of range/);
    expect(() => parseCron('a * * * *')).toThrow(/Invalid cron/);
    expect(describeCron('* * * * *')).toBe('Every minute');
    expect(describeCron('*/5 * * * *')).toBe('Every 5 minutes');
    expect(describeCron('0 9 * * *')).toBe('Daily at 09:00');
  });
});

describe('qoderBridge/automationsHost', () => {
  const dirs: string[] = [];
  const mkTmp = (): string => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-auto-'));
    dirs.push(d);
    return d;
  };
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  it('creates an every-minute automation, fires it on schedule and records history', async () => {
    const dataDir = mkTmp();
    let clock = new Date(2026, 11, 10, 10, 0, 10);
    const calls: string[] = [];
    const runner: AutomationRunner = async (auto, trigger, onSession) => {
      calls.push(`${auto.name}:${trigger}`);
      onSession('sess-1');
      return { sessionId: 'sess-1', summary: 'RUN_OK' };
    };
    const host = new AutomationsHost({ dataDir, runner, now: () => clock });
    const rec = host.create({
      name: 'Minute job',
      prompt: 'say hi',
      scheduleType: 'interval',
      intervalMinutes: 1,
    });
    expect(rec.cronExpr).toBe('* * * * *');
    expect(rec.nextRunAt).toBe(new Date(2026, 11, 10, 10, 1, 0).toISOString());

    expect(host.tick()).toHaveLength(0);
    clock = new Date(2026, 11, 10, 10, 1, 2);
    await Promise.all(host.tick());

    const snap = host.snapshot();
    expect(calls).toEqual(['Minute job:schedule']);
    expect(snap.history).toHaveLength(1);
    expect(snap.history[0]).toMatchObject({ status: 'success', trigger: 'schedule', sessionId: 'sess-1', summary: 'RUN_OK' });
    expect(snap.automations[0].runCount).toBe(1);
    expect(snap.automations[0].nextRunAt).toBe(new Date(2026, 11, 10, 10, 2, 0).toISOString());
  });

  it('records run-now errors with duration and persists across reload', async () => {
    const dataDir = mkTmp();
    const runner: AutomationRunner = async () => {
      throw new Error('provider 500');
    };
    const host = new AutomationsHost({ dataDir, runner });
    const rec = host.create({ name: 'Fails', prompt: 'x', scheduleType: 'daily', timeOfDay: '07:30' });
    const res = await host.runNow(rec.id);
    expect(res).toMatchObject({ ok: false, error: 'provider 500' });
    host.setKeepAwake(true);
    host.update(rec.id, { enabled: false });

    const file = path.join(dataDir, 'automations', 'automations.json');
    const raw = fs.readFileSync(file);
    expect(raw[0]).not.toBe(0xef);

    const reloaded = new AutomationsHost({ dataDir, runner });
    const snap = reloaded.snapshot();
    expect(snap.keepAwake).toBe(true);
    expect(snap.automations[0]).toMatchObject({ name: 'Fails', enabled: false, lastStatus: 'error', nextRunAt: null });
    expect(snap.history[0]).toMatchObject({ status: 'error', trigger: 'manual', error: 'provider 500' });
    expect(typeof snap.history[0].durationMs).toBe('number');
  });

  it('marks interrupted runs as errors on restart and toggles keep-awake with enabled automations', () => {
    const dataDir = mkTmp();
    let active = false;
    const keepAwake = {
      start: () => {
        active = true;
      },
      stop: () => {
        active = false;
      },
      isActive: () => active,
    };
    const never: AutomationRunner = () => new Promise(() => undefined);
    const host = new AutomationsHost({ dataDir, runner: never, keepAwake });
    const rec = host.create({ name: 'Hang', prompt: 'x', scheduleType: 'hourly' });
    host.setKeepAwake(true);
    expect(active).toBe(true);
    host.update(rec.id, { enabled: false });
    expect(active).toBe(false);
    void host.runNow(rec.id);

    const reloaded = new AutomationsHost({ dataDir, runner: never });
    const h = reloaded.snapshot().history[0];
    expect(h.status).toBe('error');
    expect(h.error).toMatch(/Interrupted/);
  });

  it('S25: timeout aborts the runner signal so the goose turn is cancelled', async () => {
    const dataDir = mkTmp();
    let aborted = false;
    const runner: AutomationRunner = (_a, _t, onSession, signal) =>
      new Promise((_, reject) => {
        onSession('sess-1');
        signal.addEventListener('abort', () => {
          aborted = true;
          reject(signal.reason);
        });
      });
    const host = new AutomationsHost({ dataDir, runner, runTimeoutMs: 20 });
    const rec = host.create({ name: 'Slow', prompt: 'x', scheduleType: 'hourly' });
    const res = await host.runNow(rec.id);
    expect(aborted).toBe(true);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/timed out/);
    expect(host.isRunning(rec.id)).toBe(false);
  });

  it('S25: cancel stops a running automation', async () => {
    const dataDir = mkTmp();
    const runner: AutomationRunner = (_a, _t, _s, signal) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    const host = new AutomationsHost({ dataDir, runner });
    const rec = host.create({ name: 'Hang', prompt: 'x', scheduleType: 'hourly' });
    const run = host.runNow(rec.id);
    expect(host.cancel(rec.id)).toBe(true);
    const res = await run;
    expect(res.error).toMatch(/cancelled/);
    expect(host.cancel(rec.id)).toBe(false);
    const snap = host.snapshot();
    expect(snap.history[0].status).toBe('cancelled');
    expect(snap.automations[0].lastStatus).toBe('cancelled');
    expect(snap.automations[0].lastError).toBeUndefined();
  });

  it('S25: Stop in the task (runner reports AutomationCancelled) records a cancelled run; a timeout stays an error', async () => {
    const dataDir = mkTmp();
    const runner: AutomationRunner = async () => {
      const err = new Error('Automation run was cancelled (manual)');
      err.name = 'AutomationCancelled';
      throw err;
    };
    const host = new AutomationsHost({ dataDir, runner });
    const rec = host.create({ name: 'Stopped', prompt: 'x', scheduleType: 'hourly' });
    await host.runNow(rec.id);
    expect(host.snapshot().history[0].status).toBe('cancelled');
    const slow = new AutomationsHost({ dataDir: mkTmp(), runner: (_a, _t, _s, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))), runTimeoutMs: 20 });
    const r2 = slow.create({ name: 'Slow', prompt: 'x', scheduleType: 'hourly' });
    await slow.runNow(r2.id);
    expect(slow.snapshot().history[0].status).toBe('error');
  });

  it('S25: a one-off run missed while the app was closed runs on the next tick', async () => {
    const dataDir = mkTmp();
    let clock = new Date(2026, 11, 10, 9, 0, 0);
    const calls: string[] = [];
    const runner: AutomationRunner = async (a, _t, onSession) => {
      calls.push(a.id);
      onSession('s');
      return { sessionId: 's' };
    };
    const host = new AutomationsHost({ dataDir, runner, now: () => clock });
    const rec = host.create({ name: 'Once', prompt: 'x', scheduleType: 'once', runAt: new Date(2026, 11, 10, 10, 0, 0).toISOString() });
    expect(host.snapshot().automations[0].nextRunAt).toBeTruthy();
    clock = new Date(2026, 11, 10, 12, 0, 0);
    const reopened = new AutomationsHost({ dataDir, runner, now: () => clock });
    await Promise.all(reopened.tick());
    expect(calls).toEqual([rec.id]);
    const snap = reopened.snapshot();
    expect(snap.history[0].catchUp).toBe(true);
    expect(snap.automations[0].enabled).toBe(false);
    const again = new AutomationsHost({ dataDir, runner, now: () => clock });
    expect(again.tick()).toHaveLength(0);
  });
});
