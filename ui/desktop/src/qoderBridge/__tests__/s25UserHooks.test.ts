import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildHooksJson, HooksHost, userHookCommand } from '../hooksHost';

describe('S25 user hooks (Settings → Hooks)', () => {
  it('runs each shell through a script file, never the user text inline', () => {
    expect(userHookCommand('powershell', 'C:\\d\\a.ps1')).toBe('powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "C:/d/a.ps1"');
    expect(userHookCommand('cmd', 'C:\\d\\a.cmd')).toBe('cmd /d /c "C:/d/a.cmd"');
    expect(userHookCommand('bash', '/d/a.sh')).toBe('bash "/d/a.sh"');
  });

  it('appends user entries after the logger entry, also when the logger is off', () => {
    const user = { UserPromptSubmit: [{ matcher: '.*', hooks: [{ type: 'command' as const, command: 'x', timeout: 5 }] }] };
    const off = JSON.parse(buildHooksJson(null, false, user));
    expect(off.hooks.UserPromptSubmit).toEqual(user.UserPromptSubmit);
    const on = JSON.parse(buildHooksJson({ node: 'node', electronAsNode: false }, true, user));
    expect(on.hooks.UserPromptSubmit).toHaveLength(2);
    expect(on.hooks.UserPromptSubmit[1]).toEqual(user.UserPromptSubmit[0]);
  });

  it('writes scripts for enabled hooks only and skips events Goose never sends', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 's25-uh-'));
    const host = new HooksHost({
      gooseRoot: path.join(root, 'goose'),
      dataDir: path.join(root, 'data'),
      electronPath: process.execPath,
      userHooks: () => ({
        UserPromptSubmit: [{ matcher: '', hooks: [{ command: 'echo on', shell: 'cmd', enabled: true }, { command: 'echo off', enabled: false }] }],
        PermissionRequest: [{ hooks: [{ command: 'never' }] }],
      }),
    });
    host.install();
    const json = JSON.parse(fs.readFileSync(path.join(root, 'goose', '.agents', 'plugins', 'skein-hooks', 'hooks', 'hooks.json'), 'utf8'));
    const mine = (json.hooks.UserPromptSubmit as { matcher: string; hooks: { command: string }[] }[]).filter((e) => e.hooks[0].command.includes('/user/'));
    expect(mine).toHaveLength(1);
    expect(mine[0].matcher).toBe('.*');
    expect(mine[0].hooks).toHaveLength(1);
    expect(json.hooks.PermissionRequest).toBeUndefined();
    const files = fs.readdirSync(path.join(root, 'data', 'hooks', 'user'));
    expect(files).toEqual(['UserPromptSubmit-0-0.cmd']);
    expect(fs.readFileSync(path.join(root, 'data', 'hooks', 'user', files[0]), 'utf8')).toBe('@echo off\r\necho on\r\n');
    fs.rmSync(root, { recursive: true, force: true });
  });
});
