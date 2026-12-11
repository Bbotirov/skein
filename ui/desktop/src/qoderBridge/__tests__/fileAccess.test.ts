import { describe, expect, it } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { evaluateFileAccess, shellAbsolutePaths } from '../../shared/fileAccess';
import { buildHooksJson, fileAccessDecision } from '../hooksHost';

const home = os.homedir();
const cwd = path.resolve(os.tmpdir(), 'skein-fa', 'proj');
const outside = path.resolve(os.tmpdir(), 'skein-fa', 'other', 'secret.txt');
const attached = path.resolve(os.tmpdir(), 'skein-fa', 'refs');
const ws = { cwd, mode: 'workspace' as const };
const all = { cwd, mode: 'all' as const };

describe('evaluateFileAccess', () => {
  it('allows reads and writes inside the task folder, relative paths included', () => {
    expect(evaluateFileAccess(ws, 'developer__write', { path: 'src/a.ts', content: 'x' }, home).allowed).toBe(true);
    expect(evaluateFileAccess(ws, 'text_editor', { command: 'view', path: path.join(cwd, 'README.md') }, home).allowed).toBe(true);
  });

  it('workspace mode blocks reads outside the folder, including .. escapes', () => {
    const v = evaluateFileAccess(ws, 'developer__text_editor', { command: 'view', path: outside }, home);
    expect(v.allowed).toBe(false);
    expect(evaluateFileAccess(ws, 'read', { file_path: '../other/secret.txt' }, home).allowed).toBe(false);
  });

  it('all files mode allows reads anywhere but never writes outside the folder', () => {
    expect(evaluateFileAccess(all, 'text_editor', { command: 'view', path: outside }, home).allowed).toBe(true);
    const w = evaluateFileAccess(all, 'developer__write', { path: outside, content: 'x' }, home);
    expect(w.allowed).toBe(false);
    if (!w.allowed) expect(w.reason).toMatch(/only inside the task folder/);
    expect(evaluateFileAccess(all, 'text_editor', { command: 'str_replace', path: outside }, home).allowed).toBe(false);
  });

  it('read-only roots can be read in workspace mode but never written', () => {
    const p = { ...ws, readOnlyRoots: [attached] };
    expect(evaluateFileAccess(p, 'text_editor', { command: 'view', path: path.join(attached, 'a.md') }, home).allowed).toBe(true);
    const w = evaluateFileAccess({ ...all, readOnlyRoots: [attached] }, 'write', { path: path.join(attached, 'a.md') }, home);
    expect(w.allowed).toBe(false);
    if (!w.allowed) expect(w.reason).toMatch(/read-only/);
  });

  it('shell commands: absolute paths outside the folder are checked; writes always confined', () => {
    expect(evaluateFileAccess(ws, 'developer__shell', { command: 'echo SKEIN_ACTION_OK' }, home).allowed).toBe(true);
    expect(evaluateFileAccess(ws, 'shell', { command: `type "${outside}"` }, home).allowed).toBe(false);
    expect(evaluateFileAccess(all, 'shell', { command: `type "${outside}"` }, home).allowed).toBe(true);
    expect(evaluateFileAccess(all, 'shell', { command: `echo hi > "${outside}"` }, home).allowed).toBe(false);
    expect(evaluateFileAccess(all, 'shell', { command: 'dir /b 2>/dev/null' }, home).allowed).toBe(true);
  });

  it('extracts absolute paths but not switches or URLs', () => {
    expect(shellAbsolutePaths('cmd /c dir /b C:\\Users\\x\\a.txt https://example.com/a')).toEqual(['C:\\Users\\x\\a.txt']);
  });

  it('the Create plugin task may write exactly the listed settings file', () => {
    const settings = path.resolve(os.tmpdir(), 'skein-fa', 'settings.json');
    const plugin = { ...ws, writableFiles: [settings] };
    expect(evaluateFileAccess(plugin, 'write', { path: settings, content: '{}' }, home).allowed).toBe(true);
    expect(evaluateFileAccess(plugin, 'write', { path: settings + '.bak', content: '{}' }, home).allowed).toBe(false);
    expect(evaluateFileAccess(ws, 'write', { path: settings, content: '{}' }, home).allowed).toBe(false);
  });

  it('an attached file outside the folder is readable but not writable', () => {
    const attached = { ...ws, readOnlyRoots: [outside] };
    expect(evaluateFileAccess(attached, 'read', { path: outside }, home).allowed).toBe(true);
    expect(evaluateFileAccess(attached, 'write', { path: outside, content: 'x' }, home).allowed).toBe(false);
  });

  it('tasks without a folder are not restricted', () => {
    expect(evaluateFileAccess({ cwd: '', mode: 'workspace' }, 'write', { path: outside }, home).allowed).toBe(true);
  });
});

describe('hooks wiring', () => {
  it('logger off with the http handler keeps only PreToolUse', () => {
    const json = JSON.parse(buildHooksJson({ kind: 'http', curl: 'curl', port: 1234, token: 't' }, false, true));
    expect(Object.keys(json.hooks)).toEqual(['PreToolUse']);
  });

  it('file access refusals block and journal only when logging', () => {
    const payload = { session_id: 's1', tool_name: 'write', tool_call_id: 'c1' };
    const on = fileAccessDecision(payload, 'nope', true, () => 3);
    expect(on.decision).toEqual({ decision: 'block', reason: 'nope' });
    expect(on.lines[0]).toMatchObject({ hook: 'file-access', status: 'blocked', sessionId: 's1' });
    expect(fileAccessDecision(payload, 'nope', false, () => 3).lines).toEqual([]);
  });
});
