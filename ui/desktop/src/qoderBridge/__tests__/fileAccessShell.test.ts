import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeShellCommand, createFileAccessEvaluator, evaluateFileAccess, FILE_ACCESS_EVALUATOR_SOURCE } from '../../shared/fileAccess';
import { HooksHost } from '../hooksHost';

const home = os.homedir();
const base = path.resolve(os.tmpdir(), 'skein-fa19');
const cwd = path.join(base, 'org', 'proj');
const ws = { cwd, mode: 'workspace' as const };
const all = { cwd, mode: 'all' as const };
const sh = (command: string) => ({ command });
const allowed = (p: typeof ws | typeof all, command: string) => evaluateFileAccess(p, 'developer__shell', sh(command), home).allowed;

describe('shell analyzer: command sequences and cd (S19-B)', () => {
  it('follows cd ..\\.. && rm out of the task folder', () => {
    expect(allowed(all, 'cd ..\\.. && rm notes.txt')).toBe(false);
    expect(allowed(all, 'cd ../.. ; Remove-Item -Recurse build')).toBe(false);
    expect(allowed(ws, 'cd ..\\..')).toBe(false);
    const a = analyzeShellCommand('cd ..\\.. && rm notes.txt', cwd, home, {});
    expect(a.targets.find((t) => t.write)?.resolved).toBe(path.join(base, 'notes.txt'));
  });

  it('cd into a subfolder and back keeps writes inside', () => {
    expect(allowed(ws, 'cd src && del old.ts && cd .. && echo hi > log.txt')).toBe(true);
    expect(allowed(ws, 'pushd src\npopd\nrm x.txt')).toBe(true);
    expect(allowed(all, 'pushd ..\npopd\nrm x.txt')).toBe(true);
    expect(allowed(all, 'pushd ..\nrm x.txt')).toBe(false);
  });

  it('cd "C:\\x" ; copy writes into the new directory', () => {
    const other = path.join(base, 'other dir');
    expect(allowed(all, `cd "${other}" ; copy "${path.join(cwd, 'a.txt')}" b.txt`)).toBe(false);
    expect(allowed(all, `cd /d "${other}" & copy a.txt "${path.join(cwd, 'b.txt')}"`)).toBe(true);
    expect(allowed(ws, `cd /d "${other}" & copy a.txt "${path.join(cwd, 'b.txt')}"`)).toBe(false);
  });

  it('copy reads its sources and writes only the destination', () => {
    const src = path.join(base, 'refs', 'a.txt');
    expect(allowed(all, `copy "${src}" .\\a.txt`)).toBe(true);
    expect(allowed(all, `Copy-Item -Path "${src}" -Destination .\\a.txt`)).toBe(true);
    expect(allowed(all, `Copy-Item -Path .\\a.txt -Destination "${src}"`)).toBe(false);
    expect(allowed(all, `cp a.txt ../../b.txt`)).toBe(false);
  });

  it('expands $env:, %VAR%, $HOME and simple assignments', () => {
    const env = { USERPROFILE: path.join(base, 'user'), TEMP: path.join(base, 'tmp') };
    const w = (cmd: string) => analyzeShellCommand(cmd, cwd, home, env).targets.filter((t) => t.write).map((t) => t.resolved);
    expect(w('Remove-Item "$env:USERPROFILE\\notes.txt"')).toEqual([path.join(base, 'user', 'notes.txt')]);
    expect(w('del %TEMP%\\x.log')).toEqual([path.join(base, 'tmp', 'x.log')]);
    expect(w('rm -rf $HOME/.cache')).toEqual([path.join(home, '.cache')]);
    expect(w(`$d = "${path.join(base, 'x')}"; Set-Content -Path "$d\\a.txt" -Value hi`)).toEqual([path.join(base, 'x', 'a.txt')]);
    expect(w(`D=${path.join(base, 'y')}; touch $D/b`)).toEqual([path.join(base, 'y', 'b')]);
    expect(w("echo 'literal $HOME' > out.txt")).toEqual([path.join(cwd, 'out.txt')]);
  });

  it('unknown variables stay unknown: no new blocks', () => {
    expect(allowed(all, 'rm $target')).toBe(true);
    expect(allowed(all, 'cd $somewhere; rm notes.txt')).toBe(true);
    expect(allowed(all, 'Set-Content -Path (Join-Path $root "a.txt") -Value 1')).toBe(true);
  });

  it('quotes, PowerShell paths and mixed separators', () => {
    const out = path.join(base, 'Out Folder', 'f.txt');
    expect(allowed(all, `Set-Content -LiteralPath '${out}' -Value 'C:\\not\\a\\path'`)).toBe(false);
    expect(allowed(all, `Set-Content -Path .\\f.txt -Value '${out}'`)).toBe(true);
    expect(allowed(all, `"hi" | Out-File -FilePath "${out.replace(/\\/g, '/')}"`)).toBe(false);
    expect(allowed(all, `cd src/../.. ; mkdir new`)).toBe(false);
    expect(allowed(ws, `cd src\\..\\lib/ && type a.txt`)).toBe(true);
  });

  it('redirections: fd copies and null devices are not files', () => {
    expect(allowed(ws, 'dir 2>&1 > listing.txt')).toBe(true);
    expect(allowed(ws, 'git status 2>$null; npm test *> nul')).toBe(true);
    expect(allowed(all, 'cd .. && echo x >> ..\\log.txt')).toBe(false);
  });

  it('nested shells are analyzed with the current directory', () => {
    expect(allowed(all, 'cmd /c "cd src && del a.txt"')).toBe(true);
    expect(allowed(all, 'cmd /c "cd ..\\.. && del a.txt"')).toBe(false);
    expect(allowed(all, `powershell -Command "Remove-Item '${path.join(base, 'z.txt')}'"`)).toBe(false);
  });

  it('reading outside after cd: blocked in Workspace only, allowed in All files', () => {
    expect(allowed(ws, 'cd ..\\.. && type secret.txt')).toBe(false);
    expect(allowed(all, 'cd ..\\.. && type secret.txt')).toBe(true);
  });

  it('commands without paths are not affected', () => {
    for (const c of ['npm test', 'git log --oneline -5 main..HEAD', 'echo SKEIN_ACTION_OK', 'node -e "console.log(1+1)"', 'curl https://example.com/a/../b']) {
      expect(allowed(ws, c)).toBe(true);
    }
  });
});

describe('node fallback hook script decides like the handler (S19-A)', () => {
  it.runIf(process.platform === 'win32')('understands Git Bash drive paths', () => {
    const msys = (p: string) => `/${p[0].toLowerCase()}${p.slice(2).replaceAll('\\', '/')}`;
    expect(allowed(ws, `cd ${msys(cwd)} && ls -la && find . -maxdepth 3 -name "STATE.md" -newermt "2026-12-15" 2>/dev/null | head -50`)).toBe(true);
    expect(allowed(all, `echo hi > ${msys(cwd)}/a.txt`)).toBe(true);
    expect(allowed(all, `rm "${msys(cwd)}/a.txt"`)).toBe(true);
    expect(allowed(ws, `cat ${msys(base)}/secret.txt`)).toBe(false);
    expect(allowed(all, `rm -rf ${msys(base)}/other`)).toBe(false);
    expect(allowed(ws, `cd ${msys(cwd)}/.. && cat secret.txt`)).toBe(false);
    expect(allowed(ws, 'cat /d/private/x.txt')).toBe(false);
  });

  it('search patterns and printed text are not paths', () => {
    for (const command of [
      'grep -rn "/api/users" src',
      "rg '/api/users' src",
      "sed -n '/^start/,/^end/p' a.txt",
      "sed -i '/debug/d' a.txt",
      "awk '/foo/ {print $1}' a.txt",
      'echo "/health is up"',
    ]) expect(allowed(ws, command), command).toBe(true);
  });

  it('files next to a pattern are still checked', () => {
    const out = path.join(base, 'secret.txt');
    for (const command of [
      `grep x "${out}"`,
      `grep -ex "${out}"`,
      `grep -f "${out}" a.txt`,
      `rg --files "${out}"`,
      `sed -n 1p "${out}"`,
      `echo x > "${out}"`,
      'grep x /etc/passwd',
      'grep -ex /etc/passwd',
      `awk 'BEGIN { getline l < "/etc/passwd" }'`,
      "sed 's/a/b/w /etc/out' a.txt",
    ]) expect(allowed(ws, command), command).toBe(false);
  });

  it('the evaluator source is self-contained', () => {
    const fromSource = (new Function(`return (${FILE_ACCESS_EVALUATOR_SOURCE})`)() as typeof createFileAccessEvaluator)(path);
    for (const c of ['cd ..\\.. && rm a', 'type C:\\x\\y.txt', 'echo hi > out.txt', 'cmd /c "del ..\\..\\z"']) {
      for (const p of [ws, all]) expect(fromSource.evaluateFileAccess(p, 'shell', sh(c), home)).toEqual(evaluateFileAccess(p, 'shell', sh(c), home));
    }
  });

  it('the installed script blocks from file-access.json, also with the logger off', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-fa19-hooks-'));
    const dataDir = path.join(root, 'data');
    const host = new HooksHost({
      gooseRoot: root,
      dataDir,
      preferHttp: false,
      findExecutable: (exe) => (exe === 'node' ? process.execPath : 'sh'),
      fileAccessFor: () => undefined,
    });
    expect(host.install().installed).toBe(true);
    host.syncFileAccess({ parent: ws, child: all });
    const pluginDir = path.join(root, '.agents', 'plugins', 'skein-hooks');
    const run = (payload: object) =>
      JSON.parse(execFileSync(process.execPath, [path.join(pluginDir, 'skein-hook.cjs'), 'PreToolUse'], { input: JSON.stringify(payload), encoding: 'utf8' }));
    const outside = path.join(base, 'elsewhere', 'n.txt');
    const cases: Array<[string, string, object]> = [
      ['parent', 'developer__text_editor', { command: 'view', path: outside }],
      ['child', 'developer__text_editor', { command: 'view', path: outside }],
      ['child', 'developer__write', { path: outside, content: 'x' }],
      ['child', 'developer__shell', { command: 'cd ..\\.. && del a.txt' }],
      ['nobody', 'developer__write', { path: outside, content: 'x' }],
    ];
    const results = cases.map(([sid, tool, input]) => run({ event: 'PreToolUse', session_id: sid, tool_name: tool, tool_input: input }));
    const policies: Record<string, typeof ws | typeof all> = { parent: ws, child: all };
    cases.forEach(([sid, tool, input], i) => {
      const p = policies[sid];
      const v = p ? evaluateFileAccess(p, tool, input, home) : { allowed: true as const };
      expect(results[i]).toEqual(v.allowed ? { decision: 'allow' } : { decision: 'block', reason: v.reason });
    });
    expect(results.map((r) => r.decision)).toEqual(['block', 'allow', 'block', 'block', 'allow']);
    const journal = fs.readFileSync(host.getEventsFile(), 'utf8');
    expect(journal).toMatch(/"hook":"file-access"/);
    host.setEnabled('skein-hooks', false);
    const hooksJson = JSON.parse(fs.readFileSync(path.join(pluginDir, 'hooks', 'hooks.json'), 'utf8'));
    expect(Object.keys(hooksJson.hooks)).toEqual(['PreToolUse']);
    expect(run({ event: 'PreToolUse', session_id: 'child', tool_name: 'write', tool_input: { path: outside } }).decision).toBe('block');
    expect(run({ event: 'PreToolUse', session_id: 'child', tool_name: 'write', tool_input: { path: path.join(cwd, 'ok.txt') } }).decision).toBe('allow');
    fs.rmSync(root, { recursive: true, force: true });
  });
});

describe('subagent → parent links (S19-A)', () => {
  it('records, resolves and forgets links when a session is deleted', async () => {
    const { SubagentsHost } = await import('../subagentsHost');
    const host = new SubagentsHost({ exportSession: async () => '{}', getSessionActiveRunId: async () => null, isParentTurnActive: () => false });
    expect(host.recordChild('p', 'c1')).toBe(true);
    expect(host.recordChild('p', 'c1')).toBe(false);
    expect(host.recordChild('c1', 'c2')).toBe(true);
    expect(host.recordChild('p', 'p')).toBe(false);
    expect(host.parentOf('c2')).toBe('c1');
    host.forgetSession('p');
    expect(host.parentOf('c1')).toBeUndefined();
    expect(host.parentOf('c2')).toBe('c1');
    host.forgetSession('c1');
    expect(host.knownChildren()).toEqual([]);
  });

  it('reads parent_session_id of a sub_agent session from the Goose store, read-only', async () => {
    const { gooseParentSession } = await import('../searchHost');
    const getBuiltin = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
    const sqlite = getBuiltin?.('node:sqlite') as { DatabaseSync: new (f: string) => { exec: (s: string) => void; close: () => void } } | undefined;
    if (!sqlite) return;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-fa19-db-'));
    const db = path.join(dir, 'sessions.db');
    const w = new sqlite.DatabaseSync(db);
    w.exec(`CREATE TABLE sessions (id TEXT, session_type TEXT, parent_session_id TEXT);
      INSERT INTO sessions VALUES ('u1','user',NULL), ('s1','sub_agent','u1');`);
    w.close();
    expect(gooseParentSession(db, 's1')).toBe('u1');
    expect(gooseParentSession(db, 'u1')).toBeNull();
    expect(gooseParentSession(path.join(dir, 'missing.db'), 's1')).toBeNull();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
