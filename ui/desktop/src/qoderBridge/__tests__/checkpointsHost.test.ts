import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CheckpointsHost, MAX_CHECKPOINTS_PER_SESSION } from '../checkpointsHost';

describe('qoderBridge/checkpointsHost (shadow git)', () => {
  const dirs: string[] = [];
  const mkTmp = (): string => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-cp-'));
    dirs.push(d);
    return d;
  };
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  it('snapshots, restores modified/deleted files, removes newer files (S24 v2), skips .env and never touches project .git', async () => {
    const work = mkTmp();
    const dataDir = mkTmp();
    execFileSync('git', ['init', '--quiet', work]);
    const projectGitBefore = fs.readdirSync(path.join(work, '.git')).sort();
    fs.writeFileSync(path.join(work, 'a.txt'), 'v1');
    fs.mkdirSync(path.join(work, 'src'));
    fs.writeFileSync(path.join(work, 'src', 'b.ts'), 'export const b = 1;');
    fs.writeFileSync(path.join(work, '.env'), 'SECRET=1');
    fs.writeFileSync(path.join(work, '.env.local'), 'SECRET=2');

    let t = 1_000_000;
    const host = new CheckpointsHost({ dataDir, now: () => t });
    const cp1 = await host.snapshot('s1', work, 'Before prompt');
    expect(cp1).toMatchObject({ initial: true, fileCount: 2, reason: 'Before prompt' });
    expect(cp1!.files.sort()).toEqual(['a.txt', 'src/b.ts']);

    t += 1000;
    expect(await host.snapshot('s1', work, 'Before write')).toBeNull();

    fs.writeFileSync(path.join(work, 'a.txt'), 'v2');
    fs.rmSync(path.join(work, 'src', 'b.ts'));
    fs.writeFileSync(path.join(work, 'new.txt'), 'created later');
    t += 5000;
    const cp2 = await host.snapshot('s1', work, 'Before shell');
    expect(cp2!.files.sort()).toEqual(['a.txt', 'new.txt', 'src/b.ts']);
    t += 5000;
    expect(await host.snapshot('s1', work, 'no change')).toBeNull();

    const res = await host.restore('s1', cp1!.id);
    expect(res.restoredFiles).toBe(2);
    expect(fs.readFileSync(path.join(work, 'a.txt'), 'utf8')).toBe('v1');
    expect(fs.readFileSync(path.join(work, 'src', 'b.ts'), 'utf8')).toBe('export const b = 1;');
    // S24-K restore v2: a file created after the checkpoint is removed; .env* is never captured nor touched.
    expect(fs.existsSync(path.join(work, 'new.txt'))).toBe(false);
    expect(res.removedFiles).toBe(1);
    expect(res.skippedPatterns).toContain('.env*');
    expect(fs.readFileSync(path.join(work, '.env'), 'utf8')).toBe('SECRET=1');

    const list = host.list('s1');
    expect(list[0].id).toBe(cp2!.id);
    expect(list.map((c) => c.id)).toContain(cp1!.id);
    expect(fs.readdirSync(path.join(work, '.git')).sort()).toEqual(projectGitBefore);
    expect(execFileSync('git', ['-C', work, 'status', '--porcelain'], { encoding: 'utf8' })).not.toContain('skein');
    const stateRaw = fs.readFileSync(path.join(dataDir, 'checkpoints', 's1', 'skein-checkpoints.json'));
    expect(stateRaw[0]).not.toBe(0xef);
  }, 60000);

  it(`caps history at ${MAX_CHECKPOINTS_PER_SESSION} per session and refuses unsafe work trees`, async () => {
    const work = mkTmp();
    const dataDir = mkTmp();
    const host = new CheckpointsHost({ dataDir, debounceMs: 0 });
    for (let i = 0; i < MAX_CHECKPOINTS_PER_SESSION + 3; i += 1) {
      fs.writeFileSync(path.join(work, 'f.txt'), `rev ${i}`);
      await host.snapshot('s2', work, `rev ${i}`);
    }
    const list = host.list('s2');
    expect(list).toHaveLength(MAX_CHECKPOINTS_PER_SESSION);
    expect(list[0].reason).toBe(`rev ${MAX_CHECKPOINTS_PER_SESSION + 2}`);
    expect(await host.snapshot('s3', os.homedir(), 'home')).toBeNull();
    expect(await host.snapshot('s3', path.join(work, 'missing'), 'missing')).toBeNull();
    // About 260 git starts; a loaded Windows machine needs 0.3 s for each.
  }, 180000);
  it('forget waits for a running snapshot and removes the session checkpoints without throwing', async () => {
    const work = mkTmp();
    const dataDir = mkTmp();
    fs.writeFileSync(path.join(work, 'a.txt'), 'v1');
    const host = new CheckpointsHost({ dataDir, now: () => 5_000_000 });
    const pending = host.snapshot('s-del', work, 'Before prompt');
    await expect(host.forget('s-del')).resolves.toBe(true);
    await pending;
    expect(fs.existsSync(path.join(dataDir, 'checkpoints', 's-del'))).toBe(false);
    expect(host.list('s-del')).toEqual([]);
    await expect(host.forget('never-existed')).resolves.toBe(true);
  }, 60000);
});
