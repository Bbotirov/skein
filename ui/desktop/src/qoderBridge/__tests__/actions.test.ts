import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { terminalInput, validateActions, workspaceKey } from '../../shared/actions';
import { ActionsHost } from '../actionsHost';

describe('workspace actions', () => {
  it('validates name, icon and command with readable errors', () => {
    expect(validateActions([{ name: ' Test ', icon: 'flask', command: ' echo SKEIN_ACTION_OK ' }])[0]).toMatchObject({
      name: 'Test',
      icon: 'flask',
      command: 'echo SKEIN_ACTION_OK',
    });
    expect(() => validateActions([{ name: '', icon: 'flask', command: 'x' }])).toThrow(/name is required/);
    expect(() => validateActions([{ name: 'a', icon: 'nope', command: 'x' }])).toThrow(/unknown icon/);
    expect(() => validateActions([{ name: 'a', icon: 'play', command: '' }])).toThrow(/command is required/);
    expect(() => validateActions([{ name: 'a', icon: 'play', command: 'echo \u0007' }])).toThrow(/control characters/);
    expect(() => validateActions('x')).toThrow(/list/);
  });

  it('keys workspaces case-insensitively on Windows', () => {
    expect(workspaceKey('C:/Proj/App/', 'win32')).toBe('c:\\proj\\app');
    expect(workspaceKey('/home/a/App/', 'linux')).toBe('/home/a/App');
  });

  it('turns multi-line commands into Enter-terminated lines', () => {
    expect(terminalInput('npm ci\n\nnpm test  ')).toBe('npm ci\rnpm test\r');
  });

  it('stores actions per workspace in actions.json without BOM', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-actions-'));
    const host = new ActionsHost(dir);
    const a = path.join(dir, 'a');
    const b = path.join(dir, 'b');
    host.save(a, [{ name: 'Echo', icon: 'terminal', command: 'echo SKEIN_ACTION_OK' }]);
    expect(host.list(a)).toHaveLength(1);
    expect(host.list(b)).toEqual([]);
    const raw = fs.readFileSync(path.join(dir, 'actions.json'));
    expect(raw[0]).not.toBe(0xef);
    host.save(a, []);
    expect(new ActionsHost(dir).list(a)).toEqual([]);
    expect(() => host.save('relative', [])).toThrow(/absolute/);
  });
});
