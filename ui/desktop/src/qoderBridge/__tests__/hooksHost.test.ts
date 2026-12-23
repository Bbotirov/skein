import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gitShellDir } from '../../gitShellDir';
import { describe, expect, it } from 'vitest';
import { GOOSE_HOOK_EVENTS } from '../../shared/hooks';
import {
  buildHookCommand,
  buildHooksJson,
  evaluateHookEvent,
  groupHookTurns,
  HooksHost,
  parseHookEvents,
  readPluginHooks,
  SKEIN_HOOKS_PLUGIN,
  TOOL_HOLD_REASON,
} from '../hooksHost';

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'skein-hooks-'));
}

function runScript(pluginDir: string, event: string, payload: object): string {
  return execFileSync(process.execPath, [path.join(pluginDir, 'skein-hook.cjs'), event], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
  });
}

describe('hooks host', () => {
  it('hooks.json covers every Goose event with a sh-style command, and is empty when off', () => {
    const json = JSON.parse(buildHooksJson({ node: 'C:\\Program Files\\nodejs\\node.exe', electronAsNode: false }, true));
    expect(Object.keys(json.hooks)).toEqual([...GOOSE_HOOK_EVENTS]);
    expect(json.hooks.Stop[0].hooks[0].command).toBe('"C:/Program Files/nodejs/node.exe" "${PLUGIN_ROOT}/skein-hook.cjs" Stop');
    const viaElectron = JSON.parse(buildHooksJson({ node: 'C:\\x\\electron.exe', electronAsNode: true }, true));
    expect(viaElectron.hooks.Stop[0].hooks[0].command.startsWith('ELECTRON_RUN_AS_NODE=1 ')).toBe(true);
    expect(Object.keys(JSON.parse(buildHooksJson({ node: 'n', electronAsNode: false }, false)).hooks)).toEqual(['PreToolUse']);
  });

  it('parses JSONL, skips torn lines, groups a session into turns by UserPromptSubmit', () => {
    const lines = [
      { id: '1', ts: 't1', plugin: 'skein-hooks', hook: 'h', event: 'SessionStart', sessionId: 's', durationMs: 1, status: 'ok' },
      { id: '2', ts: 't2', plugin: 'skein-hooks', hook: 'h', event: 'UserPromptSubmit', sessionId: 's', durationMs: 1, status: 'ok', prompt: 'first' },
      { id: '3', ts: 't3', plugin: 'skein-hooks', hook: 'h', event: 'Stop', sessionId: 's', durationMs: 1, status: 'ok' },
      { id: '4', ts: 't4', plugin: 'skein-hooks', hook: 'h', event: 'UserPromptSubmit', sessionId: 'other', durationMs: 1, status: 'ok', prompt: 'x' },
      { id: '5', ts: 't5', plugin: 'skein-hooks', hook: 'h', event: 'UserPromptSubmit', sessionId: 's', durationMs: 1, status: 'ok', prompt: 'second' },
    ];
    const recs = parseHookEvents(`${lines.map((l) => JSON.stringify(l)).join('\n')}\n{"torn`);
    expect(recs).toHaveLength(5);
    const turns = groupHookTurns(recs, 's');
    expect(turns.map((t) => [t.prompt, t.runs.length])).toEqual([
      ['first', 2],
      ['second', 1],
    ]);
  });

  it('installs the plugin inside the data root only, and the script logs, blocks by rule and respects off', () => {
    const root = tmp();
    const dataDir = path.join(root, 'data');
    const host = new HooksHost({ gooseRoot: root, dataDir, findExecutable: (exe) => (exe === 'node' ? process.execPath : 'sh') });
    expect(host.install().installed).toBe(true);
    const pluginDir = path.join(root, '.agents', 'plugins', SKEIN_HOOKS_PLUGIN);
    expect(readPluginHooks(pluginDir).name).toBe(SKEIN_HOOKS_PLUGIN);
    expect(readPluginHooks(pluginDir).events).toHaveLength(GOOSE_HOOK_EVENTS.length);
    for (const f of ['skein-hook.cjs', 'hooks/hooks.json', '.plugin/plugin.json']) {
      expect(fs.readFileSync(path.join(pluginDir, f))[0]).not.toBe(0xef);
    }

    expect(JSON.parse(runScript(pluginDir, 'PreToolUse', { event: 'PreToolUse', session_id: 's1', tool_name: 'shell', tool_input: { command: 'echo hi' } }))).toEqual({ decision: 'allow' });
    host.saveRules([{ id: 'r1', enabled: true, toolPattern: '^shell$', inputPattern: 'rm\\s+-rf', reason: 'no rm -rf' }]);
    const blocked = JSON.parse(runScript(pluginDir, 'PreToolUse', { event: 'PreToolUse', session_id: 's1', tool_name: 'shell', tool_input: { command: 'rm -rf /' } }));
    expect(blocked).toEqual({ decision: 'block', reason: 'no rm -rf' });
    runScript(pluginDir, 'PreToolUseResult', { event: 'PreToolUseResult', session_id: 's1', tool_name: 'shell', decision: 'deny', blocked_by: 'other-plugin' });

    const recs = host.readRecords();
    expect(recs.map((r) => `${r.plugin}:${r.event}:${r.status}`)).toEqual([
      'skein-hooks:PreToolUse:ok',
      'skein-hooks:PreToolUse:blocked',
      'skein-hooks:PreToolUseResult:ok',
      'other-plugin:PreToolUse:blocked',
    ]);
    expect(recs[0].durationMs).toBeGreaterThan(0);

    host.setEnabled(SKEIN_HOOKS_PLUGIN, false);
    expect(JSON.parse(runScript(pluginDir, 'Stop', { event: 'Stop', session_id: 's1' }))).toEqual({ decision: 'allow' });
    expect(host.readRecords()).toHaveLength(4);
    // S24-L: with the logger off only PreToolUse stays (file access + plan lock).
    expect(readPluginHooks(pluginDir).events).toEqual(['PreToolUse']);
    const snap = host.snapshot();
    expect(snap.plugins.find((p) => p.name === SKEIN_HOOKS_PLUGIN)).toMatchObject({ enabled: false, toggleable: true, runCount: 3 });
    expect(snap.plugins.find((p) => p.name === 'other-plugin')).toBeUndefined();
  });

  it('reports a clear reason when hooks cannot run', () => {
    expect(new HooksHost({ dataDir: tmp() }).unavailableReason()).toMatch(/isolated data root/);
    const noSh = new HooksHost({ gooseRoot: tmp(), dataDir: tmp(), findExecutable: (exe) => (exe === 'node' ? process.execPath : null) });
    if (process.platform === 'win32') expect(noSh.unavailableReason()).toMatch(/sh -c/);
    const noNode = new HooksHost({ gooseRoot: tmp(), dataDir: tmp(), findExecutable: () => null });
    expect(noNode.unavailableReason()).toMatch(/Node runtime/);
  });

  it('flags an invalid workspace plugin instead of staying silent', () => {
    const cwd = tmp();
    const bad = path.join(cwd, '.agents', 'plugins', 'broken');
    fs.mkdirSync(path.join(bad, 'hooks'), { recursive: true });
    fs.writeFileSync(path.join(bad, 'hooks', 'hooks.json'), '{ not json');
    const root = tmp();
    const host = new HooksHost({ gooseRoot: root, dataDir: path.join(root, 'data'), findExecutable: () => process.execPath });
    const p = host.snapshot(cwd).plugins.find((x) => x.name === 'broken');
    expect(p).toMatchObject({ scope: 'workspace', status: 'invalid', toggleable: false });
    expect(p?.statusDetail).toMatch(/not valid JSON/);
  });

  it.runIf(process.platform === 'win32')('Test runs the real script through sh -c and returns its record', async () => {
    const root = tmp();
    const host = new HooksHost({ gooseRoot: root, dataDir: path.join(root, 'data') });
    if (host.unavailableReason()) return;
    host.install();
    const rec = await host.test();
    expect(rec).toMatchObject({ event: 'Test', status: 'ok', plugin: SKEIN_HOOKS_PLUGIN, sessionId: 'skein-hooks-test' });
  });
});

describe('long-lived hook handler (S17)', () => {
  const strip = (r: Record<string, unknown>) => {
    const { id: _id, ts: _ts, durationMs: _d, ...rest } = r;
    return rest;
  };

  it('decides and journals exactly like the node script on the same inputs', () => {
    const root = tmp();
    const dataDir = path.join(root, 'data');
    const host = new HooksHost({ gooseRoot: root, dataDir, findExecutable: (exe) => (exe === 'node' ? process.execPath : 'sh') });
    host.install();
    const pluginDir = path.join(root, '.agents', 'plugins', SKEIN_HOOKS_PLUGIN);
    // A hand-edited rules.json may hold a broken regex: both paths must skip it the same way.
    fs.writeFileSync(
      path.join(dataDir, 'hooks', 'rules.json'),
      JSON.stringify([
        { id: 'r2', enabled: true, toolPattern: '(', inputPattern: '.*', reason: 'broken regex is skipped' },
        { id: 'r1', enabled: true, toolPattern: '^shell$', inputPattern: 'rm\\s+-rf', reason: 'no rm -rf' },
      ]),
    );
    host.setPlanLock('locked', true);
    const cases: Array<[string, object]> = [
      ['PreToolUse', { event: 'PreToolUse', session_id: 's1', tool_name: 'shell', tool_input: { command: 'echo hi' }, tool_call_id: 'c1' }],
      ['PreToolUse', { event: 'PreToolUse', session_id: 's1', tool_name: 'shell', tool_input: { command: 'rm -rf /' } }],
      ['PreToolUse', { event: 'PreToolUse', session_id: 'locked', tool_name: 'developer__write', tool_input: { path: 'a' } }],
      ['PreToolUse', { event: 'PreToolUse', session_id: 'locked', tool_name: 'developer__shell', tool_input: { command: 'git status' } }],
      ['PreToolUse', { event: 'PreToolUse', session_id: 'locked', tool_name: 'developer__shell', tool_input: { command: 'ls > out.txt' } }],
      ['PreToolUseResult', { event: 'PreToolUseResult', session_id: 's1', tool_name: 'shell', decision: 'deny', blocked_by: 'other-plugin', reason: 'nope' }],
      ['UserPromptSubmit', { event: 'UserPromptSubmit', session_id: 's1', message: 'hello', matcher_context: 'm' }],
      ['Stop', {}],
    ];
    for (const [ev, payload] of cases) {
      const before = host.readRecords().length;
      const scriptOut = JSON.parse(runScript(pluginDir, ev, payload));
      const scriptLines = host.readRecords().slice(before);
      const cfg = { enabled: true, rulesFile: path.join(dataDir, 'hooks', 'rules.json'), planLockFile: path.join(dataDir, 'hooks', 'plan-lock.json') };
      const mine = evaluateHookEvent(JSON.parse(JSON.stringify(payload)), ev, cfg, () => 0.2);
      expect(mine.decision).toEqual(scriptOut);
      expect(mine.lines.map((l) => strip(l as unknown as Record<string, unknown>))).toEqual(scriptLines.map((l) => strip(l as unknown as Record<string, unknown>)));
      expect(mine.lines.map((l) => Object.keys(JSON.parse(JSON.stringify(l))))).toEqual(scriptLines.map((l) => Object.keys(l)));
    }
    expect(evaluateHookEvent({ event: 'Stop' }, 'Stop', { enabled: false, rulesFile: '', planLockFile: '' }, () => 1)).toEqual({ decision: { decision: 'allow' }, lines: [] });
  });

  it('curl command posts to the loopback handler with a bearer token', () => {
    const cmd = buildHookCommand({ kind: 'http', curl: 'C:\\Windows\\System32\\curl.exe', port: 4567, token: 'abc' }, 'PreToolUse');
    expect(cmd).toContain('"C:/Windows/System32/curl.exe"');
    expect(cmd).toContain('Authorization: Bearer abc');
    expect(cmd).toContain('--data-binary @-');
    expect(cmd).toContain('http://127.0.0.1:4567/hook/PreToolUse');
  });

  it.runIf(process.platform === 'win32')('one handler serves every event: hooks.json runs curl through sh -c, logs, blocks, respects off', async () => {
    const root = tmp();
    const dataDir = path.join(root, 'data');
    const host = new HooksHost({ gooseRoot: root, dataDir });
    if (host.unavailableReason()) return;
    host.install();
    await host.startServer();
    try {
      expect(host.handlerMode()).toBe('http');
      const pluginDir = path.join(root, '.agents', 'plugins', SKEIN_HOOKS_PLUGIN);
      const hooksJson = JSON.parse(fs.readFileSync(path.join(pluginDir, 'hooks', 'hooks.json'), 'utf8'));
      const cmdFor = (ev: string) => hooksJson.hooks[ev][0].hooks[0].command as string;
      expect(cmdFor('PreToolUse')).toMatch(/curl\.exe/);
      // Async spawn: the handler lives in this process, so spawnSync would block it.
      const shRun = (command: string, input: string) =>
        new Promise<{ status: number | null; stdout: string }>((resolve, reject) => {
          const bin = gitShellDir(process.env.PATH ?? '');
          const child = spawn(bin ? path.join(bin, 'sh.exe') : 'sh', ['-c', command], { windowsHide: true });
          let stdout = '';
          child.stdout.on('data', (d) => (stdout += String(d)));
          child.on('error', reject);
          child.on('close', (status) => resolve({ status, stdout }));
          child.stdin.end(input);
        });
      const sh = (ev: string, payload: object) => shRun(cmdFor(ev), JSON.stringify(payload));
      const ok = await sh('PreToolUse', { event: 'PreToolUse', session_id: 's', tool_name: 'shell', tool_input: { command: 'echo ' + 'x'.repeat(5000) } });
      expect(ok.status).toBe(0);
      expect(JSON.parse(ok.stdout)).toEqual({ decision: 'allow' });
      host.saveRules([{ id: 'r', enabled: true, toolPattern: 'shell', inputPattern: 'FORBIDDEN', reason: 'nope' }]);
      expect(JSON.parse((await sh('PreToolUse', { event: 'PreToolUse', session_id: 's', tool_name: 'shell', tool_input: { command: 'FORBIDDEN' } })).stdout)).toEqual({ decision: 'block', reason: 'nope' });
      expect(host.readRecords().map((r) => r.status)).toEqual(['ok', 'blocked']);
      const rec = await host.test();
      expect(rec).toMatchObject({ event: 'Test', status: 'ok', sessionId: 'skein-hooks-test' });
      // wrong token is refused and nothing is logged
      const bad = await shRun(cmdFor('Stop').replace(/Bearer [0-9a-f]+/, 'Bearer wrong') + ' -w "%{http_code}"', '{}');
      expect(bad.stdout).toContain('401');
      host.setEnabled(SKEIN_HOOKS_PLUGIN, false);
      // S24-L: with the logger off only PreToolUse stays (file access + plan lock).
    expect(readPluginHooks(pluginDir).events).toEqual(['PreToolUse']);
      expect(JSON.parse((await sh('Stop', { event: 'Stop', session_id: 's' })).stdout)).toEqual({ decision: 'allow' });
      expect(host.readRecords()).toHaveLength(3);
    } finally {
      await host.close();
    }
  });
});

describe('tools held until the turn checkpoint is saved', () => {
  async function startedHost(toolHoldLimitMs?: number) {
    const root = tmp();
    const host = new HooksHost({ gooseRoot: root, dataDir: path.join(root, 'data'), toolHoldLimitMs });
    host.install();
    await host.startServer();
    const runtime = host.hookRuntime();
    const post = async (event: string, sessionId: string): Promise<unknown> => {
      if (!runtime || !('kind' in runtime)) throw new Error('no http handler');
      const res = await fetch(`http://127.0.0.1:${runtime.port}/hook/${event}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${runtime.token}` },
        body: JSON.stringify({ event, session_id: sessionId, tool_name: 'write', tool_input: {} }),
      });
      return res.json();
    };
    return { host, post };
  }

  it.runIf(process.platform === 'win32')('answers only after the hold settles, and only that session waits', async () => {
    const { host, post } = await startedHost();
    try {
      let release: () => void = () => undefined;
      expect(host.holdTools('held', new Promise<void>((resolve) => (release = resolve)))).toBe(true);
      let answered = false;
      const tool = post('PreToolUse', 'held').then((r) => {
        answered = true;
        return r;
      });
      expect(await post('PreToolUse', 'other')).toEqual({ decision: 'allow' });
      expect(await post('Stop', 'held')).toEqual({ decision: 'allow' });
      expect(answered).toBe(false);
      release();
      expect(await tool).toEqual({ decision: 'allow' });
      expect(await post('PreToolUse', 'held')).toEqual({ decision: 'allow' });
    } finally {
      await host.close();
    }
  });

  it.runIf(process.platform === 'win32')('a failed checkpoint releases the tools; one that is too slow blocks with a retry reason', async () => {
    const { host, post } = await startedHost(50);
    try {
      host.holdTools('failed', Promise.reject(new Error('git missing')));
      expect(await post('PreToolUse', 'failed')).toEqual({ decision: 'allow' });
      host.holdTools('slow', new Promise(() => undefined));
      expect(await post('PreToolUse', 'slow')).toEqual({ decision: 'block', reason: TOOL_HOLD_REASON });
    } finally {
      await host.close();
    }
  });

  it('refuses to hold when the handler is not running, so the caller waits itself', () => {
    const root = tmp();
    const host = new HooksHost({ gooseRoot: root, dataDir: path.join(root, 'data'), preferHttp: false });
    expect(host.holdTools('s', Promise.resolve())).toBe(false);
  });
});

import { matchHookTurn, promptsMatch } from '../../renderer/store/hooksStore';

describe('hook turn ↔ chat message matching', () => {
  const turn = (prompt: string, n: number) => ({ prompt, startedAt: `t${n}`, runs: [] });
  it('maps the n-th repeat of a prompt to the n-th matching turn; whitespace-insensitive', () => {
    const turns = [turn('do  it', 1), turn('other', 2), turn('do it', 3)];
    expect(promptsMatch('do\n it', 'do it')).toBe(true);
    expect(matchHookTurn(turns, 'do it', 0)?.startedAt).toBe('t1');
    expect(matchHookTurn(turns, 'do it', 1)?.startedAt).toBe('t3');
    expect(matchHookTurn(turns, 'do it', 2)).toBeNull();
    expect(matchHookTurn(turns, 'missing', 0)).toBeNull();
  });
});
