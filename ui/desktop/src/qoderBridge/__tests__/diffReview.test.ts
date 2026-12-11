import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseTurnChanges, sortTurnChanges, type TurnFileChange } from '../../shared/checkpoints';
import { CheckpointsHost } from '../checkpointsHost';

const dirs: string[] = [];
function tmp(prefix: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('turn diff parsing', () => {
  it('parses numstat and name-status (-z)', () => {
    const rows = parseTurnChanges('3\t1\ta.ts\x000\t5\tgone.md\x00-\t-\timg.png\x002\t0\tnew dir/n.txt\x00', 'M\x00a.ts\x00D\x00gone.md\x00A\x00img.png\x00A\x00new dir/n.txt\x00');
    expect(rows).toEqual([
      { path: 'a.ts', status: 'modified', additions: 3, deletions: 1, binary: false },
      { path: 'gone.md', status: 'deleted', additions: 0, deletions: 5, binary: false },
      { path: 'img.png', status: 'added', additions: 0, deletions: 0, binary: true },
      { path: 'new dir/n.txt', status: 'added', additions: 2, deletions: 0, binary: false },
    ]);
    expect(parseTurnChanges('', '')).toEqual([]);
  });

  it('sorts freshest first', () => {
    const mk = (p: string, m: number): TurnFileChange => ({ path: p, status: 'modified', additions: 1, deletions: 0, binary: false, large: false, mtimeMs: m });
    expect(sortTurnChanges([mk('b', 1), mk('a', 5), mk('c', 5)]).map((f) => f.path)).toEqual(['a', 'c', 'b']);
  });
});

describe('turn diff review on the shadow git', () => {
  it('lists added/modified/deleted/binary/large files, diffs and rejects them one by one', async () => {
    const cwd = tmp('skein-diff-cwd-');
    const host = new CheckpointsHost({ dataDir: tmp('skein-diff-data-') });
    fs.writeFileSync(path.join(cwd, 'keep.txt'), 'one\ntwo\n');
    fs.writeFileSync(path.join(cwd, 'edit.txt'), 'alpha\nbeta\n');
    fs.writeFileSync(path.join(cwd, 'gone.txt'), 'bye\n');
    fs.writeFileSync(path.join(cwd, 'big.txt'), 'x'.repeat(10));
    const base = await host.markTurnBase('s1', cwd);
    expect(base).not.toBeNull();
    expect((await host.turnChanges('s1')).files).toEqual([]);

    fs.writeFileSync(path.join(cwd, 'edit.txt'), 'alpha\nBETA\ngamma\n');
    fs.rmSync(path.join(cwd, 'gone.txt'));
    fs.mkdirSync(path.join(cwd, 'sub'));
    fs.writeFileSync(path.join(cwd, 'sub', 'new.txt'), 'fresh\n');
    fs.writeFileSync(path.join(cwd, 'pic.bin'), Buffer.from([0, 1, 2, 3, 0, 255]));
    fs.writeFileSync(path.join(cwd, 'big.txt'), 'y\n'.repeat(300 * 1024));

    const changes = await host.turnChanges('s1');
    const byPath = Object.fromEntries(changes.files.map((f) => [f.path, f]));
    expect(Object.keys(byPath).sort()).toEqual(['big.txt', 'edit.txt', 'gone.txt', 'pic.bin', 'sub/new.txt']);
    expect(byPath['edit.txt']).toMatchObject({ status: 'modified', additions: 2, deletions: 1, binary: false, large: false });
    expect(byPath['gone.txt'].status).toBe('deleted');
    expect(byPath['sub/new.txt'].status).toBe('added');
    expect(byPath['pic.bin'].binary).toBe(true);
    expect(byPath['big.txt'].large).toBe(true);

    const d = await host.fileDiff('s1', 'edit.txt');
    expect(d.unavailable).toBeNull();
    expect(d.diff).toContain('-beta');
    expect(d.diff).toContain('+BETA');
    expect((await host.fileDiff('s1', 'pic.bin')).unavailable).toBe('binary');
    expect((await host.fileDiff('s1', 'big.txt')).unavailable).toBe('large');
    await expect(host.fileDiff('s1', '../outside.txt')).rejects.toThrow(/outside/);

    expect(await host.rejectFile('s1', 'edit.txt')).toEqual({ path: 'edit.txt', action: 'restored' });
    expect(fs.readFileSync(path.join(cwd, 'edit.txt'), 'utf8')).toBe('alpha\nbeta\n');
    expect(fs.existsSync(path.join(cwd, 'sub', 'new.txt'))).toBe(true);
    expect(await host.rejectFile('s1', 'sub/new.txt')).toEqual({ path: 'sub/new.txt', action: 'removed' });
    expect(fs.existsSync(path.join(cwd, 'sub', 'new.txt'))).toBe(false);
    await host.rejectFile('s1', 'gone.txt');
    expect(fs.readFileSync(path.join(cwd, 'gone.txt'), 'utf8')).toBe('bye\n');

    const rest = (await host.turnChanges('s1')).files.map((f) => f.path).sort();
    expect(rest).toEqual(['big.txt', 'pic.bin']);
    await host.rejectAll('s1', rest);
    expect((await host.turnChanges('s1')).files).toEqual([]);
    expect(fs.existsSync(path.join(cwd, 'pic.bin'))).toBe(false);
    expect(fs.readFileSync(path.join(cwd, 'big.txt'), 'utf8')).toBe('x'.repeat(10));
    expect(fs.readFileSync(path.join(cwd, 'keep.txt'), 'utf8')).toBe('one\ntwo\n');
  }, 60000);

  it('returns no changes without a turn base', async () => {
    const host = new CheckpointsHost({ dataDir: tmp('skein-diff-data-') });
    expect((await host.turnChanges('none')).files).toEqual([]);
    await expect(host.rejectFile('none', 'a.txt')).rejects.toThrow(/No turn/);
  });
});
