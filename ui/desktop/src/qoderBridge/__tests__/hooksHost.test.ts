import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GOOSE_HOOK_EVENTS } from '../../shared/hooks';
import {
  buildHooksJson,
  groupHookTurns,
  HooksHost,
  parseHookEvents,
  readPluginHooks,
  SKEIN_HOOKS_PLUGIN,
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
    expect(JSON.parse(buildHooksJson({ node: 'n', electronAsNode: false }, false)).hooks).toEqual({});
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
    expect(readPluginHooks(pluginDir).events).toEqual([]);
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
