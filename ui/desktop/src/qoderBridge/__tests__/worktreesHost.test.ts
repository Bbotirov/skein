import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WorktreesHost, sanitizeWorktreeName } from '../worktreesHost';
import { worktreeErrorCode, type WorktreeRecord } from '../../shared/worktrees';

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'S22 Test',
  GIT_AUTHOR_EMAIL: 's22@skein.local',
  GIT_COMMITTER_NAME: 'S22 Test',
  GIT_COMMITTER_EMAIL: 's22@skein.local',
};

function git(cwd: string, args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: GIT_ENV, windowsHide: true }).trim();
}

function initRepo(dir: string, branch = 'main'): string {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ['init', '--quiet', '-b', branch]);
  git(dir, ['config', 'user.name', 'S22 Test']);
  git(dir, ['config', 'user.email', 's22@skein.local']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  fs.writeFileSync(path.join(dir, 'README.md'), '# repo\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '--quiet', '-m', 'init']);
  return dir;
}

function sequenceIds(prefix = 'wt'): () => string {
  let n = 0;
  return () => {
    n += 1;
    return `${prefix}${String(n).padStart(4, '0')}`.slice(0, 6);
  };
}

describe('qoderBridge/worktreesHost', () => {
  const dirs: string[] = [];
  const mkTmp = (): string => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-wt-'));
    dirs.push(d);
    return d;
  };
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  it('checks eligibility: non-git, no commits, real repo', () => {
    const tmp = mkTmp();
    const plain = path.join(tmp, 'plain');
    fs.mkdirSync(plain);
    const host = new WorktreesHost({ dataDir: path.join(tmp, 'data') });
    expect(host.checkEligibility(plain)).toMatchObject({ eligible: false, reason: 'notGit' });
    expect(host.checkEligibility(path.join(tmp, 'missing'))).toMatchObject({ eligible: false, reason: 'notFound' });

    const empty = path.join(tmp, 'empty');
    fs.mkdirSync(empty);
    git(empty, ['init', '--quiet', '-b', 'main']);
    expect(host.checkEligibility(empty)).toMatchObject({ eligible: false, reason: 'noCommits' });

    const repo = initRepo(path.join(tmp, 'demo-repo'));
    expect(host.checkEligibility(repo)).toMatchObject({ eligible: true, repoRoot: repo, repoName: 'demo-repo' });
    // A subfolder of a repository is not a workspace repository of its own.
    const nested = path.join(repo, 'sub');
    fs.mkdirSync(nested);
    expect(host.checkEligibility(nested)).toMatchObject({ eligible: false, reason: 'notGit' });
    expect(() => host.createWorktree({ repoPath: plain })).toThrow(/gitErrorNotGit/);
    try {
      host.createWorktree({ repoPath: empty });
      throw new Error('expected throw');
    } catch (err) {
      expect(worktreeErrorCode((err as Error).message)).toBe('gitErrorNoCommits');
    }
  }, 60000);

  it('creates named/random worktrees under <dataDir>/worktrees/<repo>-<id>, resolves branch conflicts and persists the manifest', () => {
    const tmp = mkTmp();
    const repo = initRepo(path.join(tmp, 'repo'));
    const dataDir = path.join(tmp, 'data');
    let tick = 1_700_000_000_000;
    const host = new WorktreesHost({ dataDir, randomId: sequenceIds(), now: () => (tick += 1000) });

    expect(sanitizeWorktreeName('  Feature One!  ')).toBe('feature-one');
    const named = host.createWorktree({ repoPath: repo, name: 'Feature One' });
    expect(named.record.id).toBe('wt0001');
    expect(named.record.branch).toBe('skein/feature-one');
    expect(named.record.name).toBe('feature-one');
    expect(named.record.path).toBe(path.join(dataDir, 'worktrees', 'repo-wt0001'));
    expect(fs.existsSync(named.record.path)).toBe(true);
    expect(git(repo, ['worktree', 'list', '--porcelain']).replace(/\\/g, '/')).toContain(named.record.path.replace(/\\/g, '/'));
    expect(git(named.record.path, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('skein/feature-one');

    // No name: random 6-character id becomes the branch name.
    const unnamed = host.createWorktree({ repoPath: repo });
    expect(unnamed.record.id).toBe('wt0002');
    expect(unnamed.record.name).toBe('wt0002');
    expect(unnamed.record.branch).toBe('skein/wt0002');

    // Same name again: suffix keeps branches and names unique.
    const conflict = host.createWorktree({ repoPath: repo, name: 'Feature One' });
    expect(conflict.record.branch).toBe('skein/feature-one-2');
    expect(conflict.record.name).toBe('feature-one-2');

    const manifest = JSON.parse(fs.readFileSync(path.join(dataDir, 'worktrees.json'), 'utf8')) as { worktrees: WorktreeRecord[] };
    expect(manifest.worktrees).toHaveLength(3);
    expect(manifest.worktrees[0]).toMatchObject({
      id: 'wt0001',
      repoPath: repo,
      path: named.record.path,
      branch: 'skein/feature-one',
      name: 'feature-one',
      taskId: null,
      backupRef: null,
      status: 'active',
    });
    expect(fs.readFileSync(path.join(dataDir, 'worktrees.json'))[0]).not.toBe(0xef);

    // A fresh host instance reads the same manifest; the source repo stays clean.
    const reloaded = new WorktreesHost({ dataDir, randomId: sequenceIds('zz') });
    expect(reloaded.list().worktrees.map((w) => w.id)).toEqual(['wt0001', 'wt0002', 'wt0003']);
    expect(git(repo, ['status', '--porcelain'])).toBe('');
    expect(fs.readFileSync(path.join(repo, 'README.md'), 'utf8')).toBe('# repo\n');
  }, 60000);

  it('fetches upstream before creating when enabled and starts from local HEAD when disabled', () => {
    const tmp = mkTmp();
    const remote = path.join(tmp, 'remote.git');
    fs.mkdirSync(remote);
    git(remote, ['init', '--quiet', '--bare', '-b', 'main']);
    const repo = initRepo(path.join(tmp, 'app'));
    git(repo, ['remote', 'add', 'origin', remote]);
    git(repo, ['push', '--quiet', '-u', 'origin', 'main']);

    const other = path.join(tmp, 'other');
    execFileSync('git', ['clone', '--quiet', remote, other], { encoding: 'utf8', env: GIT_ENV, windowsHide: true });
    git(other, ['config', 'user.name', 'Other']);
    git(other, ['config', 'user.email', 'other@skein.local']);
    fs.writeFileSync(path.join(other, 'remote-only.txt'), 'from remote\n');
    git(other, ['add', '-A']);
    git(other, ['commit', '--quiet', '-m', 'remote change']);
    git(other, ['push', '--quiet', 'origin', 'main']);
    const remoteTip = git(other, ['rev-parse', 'HEAD']);
    expect(git(repo, ['rev-parse', 'HEAD'])).not.toBe(remoteTip);

    const dataDir = path.join(tmp, 'data');
    const fetching = new WorktreesHost({
      dataDir,
      randomId: sequenceIds(),
      getSettings: () => ({ fetchUpstream: true, autoDelete: false, limit: 15 }),
    });
    const stamped = fetching.createWorktree({ repoPath: repo, name: 'fresh' });
    expect(fs.readFileSync(path.join(stamped.record.path, 'remote-only.txt'), 'utf8')).toBe('from remote\n');
    expect(git(stamped.record.path, ['rev-parse', 'HEAD'])).toBe(remoteTip);
    expect(git(repo, ['rev-parse', 'HEAD'])).not.toBe(remoteTip);
    expect(git(repo, ['status', '--porcelain'])).toBe('');

    const noFetch = new WorktreesHost({
      dataDir: path.join(tmp, 'data2'),
      randomId: sequenceIds('nf'),
      getSettings: () => ({ fetchUpstream: false, autoDelete: false, limit: 15 }),
    });
    const local = noFetch.createWorktree({ repoPath: repo, name: 'local' });
    expect(fs.existsSync(path.join(local.record.path, 'remote-only.txt'))).toBe(false);
    expect(git(local.record.path, ['rev-parse', 'HEAD'])).toBe(git(repo, ['rev-parse', 'HEAD']));
  }, 60000);

  it('refuses dirty delete without backup; "Back up and delete" keeps ref + patch and Restore brings the changes back', () => {
    const tmp = mkTmp();
    const repo = initRepo(path.join(tmp, 'repo'));
    const dataDir = path.join(tmp, 'data');
    let tick = 1_700_000_000_000;
    const host = new WorktreesHost({ dataDir, randomId: sequenceIds(), now: () => (tick += 1000) });
    const { record } = host.createWorktree({ repoPath: repo, name: 'dirty-demo', taskId: 'task-1' });
    const baseCommit = git(record.path, ['rev-parse', 'HEAD']);

    // Untracked file + modified tracked file.
    fs.writeFileSync(path.join(record.path, 'notes.txt'), 'uncommitted notes\n');
    fs.writeFileSync(path.join(record.path, 'README.md'), '# changed\n');

    let dirtyError: unknown = null;
    try {
      host.removeWorktree({ id: record.id });
    } catch (err) {
      dirtyError = err;
    }
    expect(worktreeErrorCode((dirtyError as Error).message)).toBe('WORKTREE_DIRTY');
    expect(fs.existsSync(record.path)).toBe(true);

    const removed = host.removeWorktree({ id: record.id, backup: true });
    expect(removed.backedUp).toBe(true);
    expect(removed.record.status).toBe('removed');
    expect(removed.record.backupRef).toBe(`refs/skein/backup/${record.id}`);
    expect(removed.record.patchPath).toBe(path.join(dataDir, 'worktrees', 'backups', `${record.id}.patch`));
    expect(fs.readFileSync(removed.record.patchPath!, 'utf8')).toContain('uncommitted notes');
    expect(fs.existsSync(record.path)).toBe(false);
    expect(git(repo, ['rev-parse', '--verify', removed.record.backupRef!])).toBeTruthy();
    // The main repository is untouched.
    expect(git(repo, ['status', '--porcelain'])).toBe('');
    expect(git(repo, ['rev-parse', 'HEAD'])).toBe(baseCommit);

    // Restore from the backup ref (patch stays as a second copy).
    const restored = host.restoreWorktree(record.id);
    expect(restored.status).toBe('active');
    expect(restored.path).toBe(record.path);
    expect(fs.readFileSync(path.join(restored.path, 'notes.txt'), 'utf8')).toBe('uncommitted notes\n');
    expect(fs.readFileSync(path.join(restored.path, 'README.md'), 'utf8')).toBe('# changed\n');
    expect(git(restored.path, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('skein/dirty-demo');

    // Restoring a copy whose backup ref is gone falls back to the patch on the recorded base commit.
    fs.writeFileSync(path.join(restored.path, 'extra.txt'), 'second round\n');
    host.removeWorktree({ id: record.id, backup: true });
    git(repo, ['update-ref', '-d', `refs/skein/backup/${record.id}`]);
    const viaPatch = host.restoreWorktree(record.id);
    expect(viaPatch.status).toBe('active');
    expect(fs.readFileSync(path.join(viaPatch.path, 'extra.txt'), 'utf8')).toBe('second round\n');
    expect(fs.readFileSync(path.join(viaPatch.path, 'notes.txt'), 'utf8')).toBe('uncommitted notes\n');

    // A patch-restored worktree is dirty again; removing it needs a backup.
    let againDirty: unknown = null;
    try {
      host.removeWorktree({ id: record.id });
    } catch (err) {
      againDirty = err;
    }
    expect(worktreeErrorCode((againDirty as Error).message)).toBe('WORKTREE_DIRTY');
    host.removeWorktree({ id: record.id, backup: true });
    expect(fs.existsSync(viaPatch.path)).toBe(false);

    // Clean removal leaves no backup record and deletes the branch.
    const clean = host.createWorktree({ repoPath: repo, name: 'clean-one' }).record;
    const cleanRemoved = host.removeWorktree({ id: clean.id });
    expect(cleanRemoved.backedUp).toBe(false);
    expect(host.getById(clean.id)).toBeNull();
    expect(fs.existsSync(clean.path)).toBe(false);
    expect(git(repo, ['branch', '--list', 'skein/clean-one'])).toBe('');
    expect(host.list().worktrees.filter((w) => w.id === record.id)).toHaveLength(1);
  }, 60000);

  it('never deletes unmanaged or foreign paths and reports locked worktrees', () => {
    const tmp = mkTmp();
    const repo = initRepo(path.join(tmp, 'repo'));
    const dataDir = path.join(tmp, 'data');
    const host = new WorktreesHost({ dataDir, randomId: sequenceIds() });
    const { record } = host.createWorktree({ repoPath: repo, name: 'guarded' });
    const foreign = path.join(tmp, 'foreign-dir');
    fs.mkdirSync(foreign);
    fs.writeFileSync(path.join(foreign, 'keep.txt'), 'do not delete');

    try {
      host.removeWorktree({ path: foreign });
      throw new Error('expected throw');
    } catch (err) {
      expect(worktreeErrorCode((err as Error).message)).toBe('WORKTREE_NOT_MANAGED');
    }
    try {
      host.removeWorktree({ path: repo });
      throw new Error('expected throw');
    } catch (err) {
      expect(worktreeErrorCode((err as Error).message)).toBe('WORKTREE_NOT_MANAGED');
    }
    expect(fs.readFileSync(path.join(foreign, 'keep.txt'), 'utf8')).toBe('do not delete');

    // A tampered manifest entry pointing outside the managed root is refused.
    const manifestPath = path.join(dataDir, 'worktrees.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { worktrees: WorktreeRecord[] };
    manifest.worktrees[0].path = foreign;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    const tampered = new WorktreesHost({ dataDir });
    try {
      tampered.removeWorktree({ id: record.id, backup: true });
      throw new Error('expected throw');
    } catch (err) {
      expect(worktreeErrorCode((err as Error).message)).toBe('WORKTREE_NOT_MANAGED');
    }
    expect(fs.existsSync(foreign)).toBe(true);
    expect(tampered.revealPath(record.id)).toBeNull();

    // Put the real path back and lock the worktree.
    manifest.worktrees[0].path = record.path;
    manifest.worktrees[0].status = 'active';
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    const lockedHost = new WorktreesHost({ dataDir });
    git(repo, ['worktree', 'lock', record.path]);
    try {
      lockedHost.removeWorktree({ id: record.id, backup: true });
      throw new Error('expected throw');
    } catch (err) {
      expect(worktreeErrorCode((err as Error).message)).toBe('WORKTREE_LOCKED');
    }
    expect(fs.existsSync(record.path)).toBe(true);
    expect(lockedHost.revealPath(record.id)).toBe(record.path);
  }, 60000);

  it('auto-cleans over-limit worktrees without active tasks only, with backup, and keeps task-linked ones', () => {
    const tmp = mkTmp();
    const repo = initRepo(path.join(tmp, 'repo'));
    const dataDir = path.join(tmp, 'data');
    let tick = 1_700_000_000_000;
    const activeTasks = new Set<string>();
    const host = new WorktreesHost({
      dataDir,
      randomId: sequenceIds('lm'),
      now: () => (tick += 60_000),
      isTaskActive: (id) => activeTasks.has(id),
      getSettings: () => ({ fetchUpstream: false, autoDelete: false, limit: 2 }),
    });

    // Two worktrees with active tasks + one idle: over the limit, but only the idle one may go.
    const keptA = host.createWorktree({ repoPath: repo, name: 'task-a' }).record;
    host.attachTask(keptA.id, 'sess-a');
    activeTasks.add('sess-a');
    const keptB = host.createWorktree({ repoPath: repo, name: 'task-b' }).record;
    host.attachTask(keptB.id, 'sess-b');
    activeTasks.add('sess-b');
    const idle1 = host.createWorktree({ repoPath: repo, name: 'idle-1' }).record;
    fs.writeFileSync(path.join(idle1.path, 'wip.txt'), 'idle work\n');

    const removedFirst = host.cleanup({ limit: 2 });
    expect(removedFirst.map((r) => r.id)).toEqual([idle1.id]);
    expect(removedFirst[0].backupRef).toBe(`refs/skein/backup/${idle1.id}`);
    expect(fs.existsSync(idle1.path)).toBe(false);
    expect(fs.existsSync(keptA.path)).toBe(true);
    expect(fs.existsSync(keptB.path)).toBe(true);
    expect(host.list().worktrees.filter((w) => w.status === 'active')).toHaveLength(2);

    // All worktrees linked to active tasks: never pruned even when over the limit.
    const activeTaskC = host.createWorktree({ repoPath: repo, name: 'task-c' }).record;
    host.attachTask(activeTaskC.id, 'sess-c');
    activeTasks.add('sess-c');
    expect(host.cleanup({ limit: 2 })).toHaveLength(0);
    expect(host.list().worktrees.filter((w) => w.status === 'active')).toHaveLength(3);

    // Archived task becomes idle: autoDelete prunes it (with backup) even under the limit.
    activeTasks.delete('sess-a');
    fs.writeFileSync(path.join(keptA.path, 'archived.txt'), 'archived work\n');
    const removedAuto = host.cleanup({ limit: 15, autoDelete: true });
    expect(removedAuto.map((r) => r.id)).toEqual([keptA.id]);
    expect(fs.existsSync(keptA.path)).toBe(false);
    expect(fs.existsSync(path.join(dataDir, 'worktrees', 'backups', `${keptA.id}.patch`))).toBe(true);

    // Restore the idle one from its backup.
    const restored = host.restoreWorktree(idle1.id);
    expect(restored.status).toBe('active');
    expect(fs.readFileSync(path.join(restored.path, 'wip.txt'), 'utf8')).toBe('idle work\n');
  }, 90000);
});
