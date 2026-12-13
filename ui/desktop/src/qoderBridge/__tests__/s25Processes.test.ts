import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { BgRegistry, bgIdsInToolOutput, type BgRecord } from '../bgRegistry';
import { findToolShell, parseCimProcessList, type OsProcess } from '../processTree';
import { ToolProcessTracker } from '../processTracker';
import { applyExtensionTimeouts, buildDefaultConfigYaml } from '../providerConfig';
import { createTurnStreamState, translateSessionUpdateToStreamEvents } from '../eventTranslator';
import type { StreamEvent } from '../../shared/chat';
import { SettingsSchema } from '../../shared/settings';

const dirs: string[] = [];
function tmp(prefix: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('S25-K tool timeout setting', () => {
  it('defaults to 300 s and is bounded 30…86400', () => {
    expect(SettingsSchema.parse({}).taskRuntime.toolTimeoutSec).toBe(300);
    expect(() => SettingsSchema.parse({ taskRuntime: { toolTimeoutSec: 5 } })).toThrow();
  });

  it('rewrites every extension timeout in config.yaml and nothing else', () => {
    const file = path.join(tmp('skein-s25-cfg-'), 'config.yaml');
    const yaml = buildDefaultConfigYaml(false);
    fs.writeFileSync(file, yaml, 'utf8');
    const count = (yaml.match(/^ {4}timeout: 300$/gm) ?? []).length;
    expect(count).toBeGreaterThan(3);
    expect(applyExtensionTimeouts(file, 1800)).toBe(true);
    const next = fs.readFileSync(file, 'utf8');
    expect((next.match(/^ {4}timeout: 1800$/gm) ?? []).length).toBe(count);
    expect(next.replace(/timeout: 1800/g, 'timeout: 300')).toBe(yaml);
    expect(applyExtensionTimeouts(file, 1800)).toBe(false);
  });
});

describe('S25-K process tree', () => {
  it('parses CIM JSON (single object and array, /Date()/ stamps)', () => {
    const one = parseCimProcessList('{"ProcessId":10,"ParentProcessId":1,"Name":"cmd.exe","CreationDate":"/Date(1796000000000)/"}');
    expect(one).toEqual([{ pid: 10, ppid: 1, name: 'cmd.exe', createdAt: 1796000000000 }]);
    expect(parseCimProcessList('not json')).toEqual([]);
  });

  it('picks the newest shell child of goose started with the tool, skipping MCP servers and taken PIDs', () => {
    const t0 = 1_796_000_000_000;
    const table: OsProcess[] = [
      { pid: 20, ppid: 7, name: 'node.exe', createdAt: t0 - 60_000 },
      { pid: 21, ppid: 7, name: 'cmd.exe', createdAt: t0 - 60_000 },
      { pid: 22, ppid: 7, name: 'powershell.exe', createdAt: t0 + 300 },
      { pid: 23, ppid: 99, name: 'cmd.exe', createdAt: t0 + 400 },
      { pid: 24, ppid: 7, name: 'cmd.exe', createdAt: t0 + 900 },
    ];
    expect(findToolShell(table, 7, t0, new Set())).toBe(24);
    expect(findToolShell(table, 7, t0, new Set([24]))).toBe(22);
    expect(findToolShell(table, 7, t0 + 10_000, new Set())).toBeNull();
  });
});

describe('S25-K tracker: live output, PID, kill, background list', () => {
  it('streams output while running; the final output replaces it', () => {
    const seen: number[] = [];
    const tr = new ToolProcessTracker((l) => seen.push(l.length));
    tr.start('s', '/w', { toolId: 't', name: 'shell', input: { command: 'npm test' } });
    tr.setLiveOutput('s', 't', 'line 1\n');
    tr.setLiveOutput('s', 't', 'line 1\nline 2\n');
    expect(tr.get('s:t')?.output).toBe('line 1\nline 2\n');
    tr.setPid('s:t', 4242);
    expect(tr.get('s:t')?.pid).toBe(4242);
    tr.end('s', 't', 'done', 'line 1\nline 2\nok');
    expect(tr.get('s:t')?.output).toBe('line 1\nline 2\nok');
  });

  it('markKilled ends only that tool; background entries are listed and found', () => {
    const tr = new ToolProcessTracker();
    tr.start('s', '/w', { toolId: 'a', name: 'shell' });
    tr.start('s', '/w', { toolId: 'b', name: 'shell' });
    tr.markKilled('s:a', '[killed]');
    expect(tr.get('s:a')?.status).toBe('cancelled');
    expect(tr.get('s:b')?.status).toBe('running');
    tr.setBackground([
      { id: 'bg:x', sessionId: 's', toolCallId: 'x', toolName: 'bg_start', command: 'npm run dev', cwd: '/w', pid: 1, status: 'running', exitCode: null, output: '', startedAt: new Date().toISOString(), kind: 'background' },
    ]);
    expect(tr.get('bg:x')?.kind).toBe('background');
    expect(tr.list().filter((p) => p.status === 'running').map((p) => p.id).sort()).toEqual(['bg:x', 's:b']);
  });

  it('in_progress content becomes tool_progress events, once per change', () => {
    const state = createTurnStreamState('g1');
    const base = { sessionUpdate: 'tool_call_update', toolCallId: 'tc1', title: 'shell', rawInput: { command: 'npm test' } };
    const mk = (status: string, text: string) => ({ ...base, status, content: [{ type: 'content', content: { type: 'text', text } }] });
    translateSessionUpdateToStreamEvents('s', 'r', 'm', { ...base, sessionUpdate: 'tool_call', status: 'pending' } as Record<string, unknown>, state);
    const a = translateSessionUpdateToStreamEvents('s', 'r', 'm', mk('in_progress', 'step 1') as Record<string, unknown>, state).events;
    const b = translateSessionUpdateToStreamEvents('s', 'r', 'm', mk('in_progress', 'step 1') as Record<string, unknown>, state).events;
    const c = translateSessionUpdateToStreamEvents('s', 'r', 'm', mk('in_progress', 'step 1\nstep 2') as Record<string, unknown>, state).events;
    expect(a.filter((e: StreamEvent) => e.type === 'tool_progress')).toHaveLength(1);
    expect(b.filter((e: StreamEvent) => e.type === 'tool_progress')).toHaveLength(0);
    expect(c.find((e: StreamEvent) => e.type === 'tool_progress')).toMatchObject({ toolId: 'tc1', output: 'step 1\nstep 2' });
  });
});

describe('S25-K background registry', () => {
  it('ties a bg_start result to the task, lists with the log tail, kills the tree', async () => {
    const dir = tmp('skein-s25-bg-');
    const log = path.join(dir, 'bg-a.log');
    fs.writeFileSync(log, 'listening on 5173\n');
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
    const rec: BgRecord = { id: 'bg-abc12-0a1b2c', pid: child.pid ?? null, command: 'npm run dev', cwd: dir, status: 'running', exitCode: null, startedAt: new Date().toISOString(), log };
    fs.writeFileSync(path.join(dir, `${rec.id}.json`), JSON.stringify(rec));
    const reg = new BgRegistry(dir);
    expect(bgIdsInToolOutput('Started bg-abc12-0a1b2c (pid 1) in /w; status running.')).toEqual(['bg-abc12-0a1b2c']);
    reg.adopt(rec.id, 'session-1');
    const [snap] = reg.snapshot();
    expect(snap).toMatchObject({ id: 'bg:bg-abc12-0a1b2c', sessionId: 'session-1', status: 'running', kind: 'background' });
    expect(snap.output).toContain('listening on 5173');
    const exited = new Promise<void>((r) => child.once('exit', () => r()));
    expect(reg.kill(rec.id)).toBe(true);
    await exited;
    expect(reg.snapshot()[0].status).toBe('cancelled');
    expect(reg.hasRunning()).toBe(false);
  });
});
