import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  WORKTREE_BRANCH_PREFIX,
  WORKTREE_DEFAULT_LIMIT,
  WORKTREE_REF_PREFIX,
  WorktreeError,
  type WorktreeCreateInput,
  type WorktreeCreateResult,
  type WorktreeDeleteInput,
  type WorktreeDeleteResult,
  type WorktreeEligibility,
  type WorktreeRecord,
  type WorktreeSnapshot,
} from '../shared/worktrees';
import { writeUtf8NoBomAtomic } from './providerConfig';

export interface WorktreeSettings {
  fetchUpstream: boolean;
  autoDelete: boolean;
  limit: number;
}

export interface WorktreesHostOptions {
  dataDir: string;
  getSettings?: () => WorktreeSettings;
  isTaskActive?: (taskId: string) => boolean;
  now?: () => number;
  randomId?: () => string;
  gitBinary?: string;
}

interface GitResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  error?: string;
}

interface ManifestFile {
  version: number;
  worktrees: WorktreeRecord[];
}

const GIT_IDENTITY = {
  GIT_AUTHOR_NAME: 'Skein Worktrees',
  GIT_AUTHOR_EMAIL: 'worktrees@skein.local',
  GIT_COMMITTER_NAME: 'Skein Worktrees',
  GIT_COMMITTER_EMAIL: 'worktrees@skein.local',
};

export function sanitizeWorktreeName(raw: string | undefined | null): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

function sanitizeDirName(raw: string): string {
  const clean = raw
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (clean || 'repo').slice(0, 48);
}

export function generateWorktreeId(random: () => number = Math.random): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 6; i += 1) out += alphabet[Math.floor(random() * alphabet.length) % alphabet.length];
  return out;
}

function isInsideDir(root: string, target: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function samePath(a: string, b: string): boolean {
  const norm = (p: string) => {
    const resolved = path.resolve(p);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return norm(a) === norm(b);
}

export class WorktreesHost {
  private readonly dataDir: string;
  private readonly manifestPath: string;
  private readonly rootDir: string;
  private readonly backupDir: string;
  private readonly gitBinary: string;
  private readonly getSettings: () => WorktreeSettings;
  private readonly isTaskActive: (taskId: string) => boolean;
  private readonly now: () => number;
  private readonly randomId: () => string;
  private records: WorktreeRecord[];

  constructor(opts: WorktreesHostOptions) {
    this.dataDir = path.resolve(opts.dataDir);
    this.manifestPath = path.join(this.dataDir, 'worktrees.json');
    this.rootDir = path.join(this.dataDir, 'worktrees');
    this.backupDir = path.join(this.rootDir, 'backups');
    this.gitBinary = opts.gitBinary ?? 'git';
    this.getSettings = opts.getSettings ?? (() => ({ fetchUpstream: false, autoDelete: false, limit: WORKTREE_DEFAULT_LIMIT }));
    this.isTaskActive = opts.isTaskActive ?? (() => false);
    this.now = opts.now ?? Date.now;
    this.randomId = opts.randomId ?? (() => generateWorktreeId(Math.random));
    this.records = this.loadManifest();
  }

  private isoNow(): string {
    return new Date(this.now()).toISOString();
  }

  private loadManifest(): WorktreeRecord[] {
    try {
      if (!fs.existsSync(this.manifestPath)) return [];
      const raw = JSON.parse(fs.readFileSync(this.manifestPath, 'utf8')) as Partial<ManifestFile> | WorktreeRecord[];
      const list = Array.isArray(raw) ? raw : Array.isArray(raw?.worktrees) ? raw.worktrees : [];
      return list
        .filter((r): r is WorktreeRecord => Boolean(r && typeof r === 'object' && typeof r.id === 'string' && typeof r.path === 'string'))
        .map((r) => ({
          ...r,
          taskId: r.taskId ?? null,
          backupRef: r.backupRef ?? null,
          status: r.status === 'removed' ? 'removed' : 'active',
        }));
    } catch {
      return [];
    }
  }

  private saveManifest(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const payload: ManifestFile = { version: 1, worktrees: this.records };
    writeUtf8NoBomAtomic(this.manifestPath, `${JSON.stringify(payload, null, 2)}\n`);
  }

  private git(args: string[], opts: { cwd?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}): GitResult {
    try {
      const stdout = execFileSync(this.gitBinary, ['-c', 'core.quotepath=false', ...args], {
        cwd: opts.cwd,
        encoding: 'utf8',
        windowsHide: true,
        timeout: opts.timeoutMs ?? 60_000,
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, ...GIT_IDENTITY, ...opts.env },
      });
      return { ok: true, stdout: String(stdout ?? ''), stderr: '' };
    } catch (err) {
      const e = err as { stdout?: unknown; stderr?: unknown; message?: string };
      return {
        ok: false,
        stdout: String(e.stdout ?? ''),
        stderr: String(e.stderr ?? ''),
        error: e.message ?? String(err),
      };
    }
  }

  private gitStrict(args: string[], code: ConstructorParameters<typeof WorktreeError>[0], what: string, timeoutMs?: number): string {
    const res = this.git(args, { timeoutMs });
    if (!res.ok) {
      const detail = (res.stderr || res.error || '').trim().split(/\r?\n/)[0] || what;
      throw new WorktreeError(code, detail);
    }
    return res.stdout;
  }

  private repoOf(record: WorktreeRecord): string {
    return record.repoPath;
  }

  private recordFor(id: string): WorktreeRecord | undefined {
    return this.records.find((r) => r.id === id);
  }

  private assertManaged(record: WorktreeRecord | undefined): WorktreeRecord {
    if (!record) throw new WorktreeError('WORKTREE_NOT_MANAGED', 'This worktree is not managed by Skein');
    const resolved = path.resolve(record.path);
    const insideRoot = isInsideDir(this.rootDir, resolved);
    const looksManaged = path.basename(resolved).endsWith(`-${record.id}`);
    if (!insideRoot || !looksManaged) {
      throw new WorktreeError('WORKTREE_NOT_MANAGED', 'This path is outside the managed worktrees folder');
    }
    return record;
  }

  public checkEligibility(repoPath: string | undefined | null): WorktreeEligibility {
    const raw = String(repoPath ?? '').trim();
    if (!raw) return { eligible: false, reason: 'notFound', message: 'Workspace path is empty' };
    const resolved = path.resolve(raw);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      return { eligible: false, reason: 'notFound', message: 'Workspace folder does not exist' };
    }
    const top = this.git(['-C', resolved, 'rev-parse', '--show-toplevel']);
    if (!top.ok || !top.stdout.trim()) {
      return { eligible: false, reason: 'notGit', message: 'Workspace is not a git repository' };
    }
    const repoRoot = path.resolve(top.stdout.trim().split(/\r?\n/)[0]);
    // The workspace itself must be the repository root: a subfolder of some outer repository is not a repo of its own.
    if (!samePath(repoRoot, resolved)) {
      return { eligible: false, reason: 'notGit', message: 'Workspace is not a git repository root' };
    }
    const head = this.git(['-C', repoRoot, 'rev-parse', '--verify', 'HEAD^{commit}']);
    if (!head.ok || !head.stdout.trim()) {
      return { eligible: false, reason: 'noCommits', repoRoot, repoName: path.basename(repoRoot), message: 'Repository has no commits yet' };
    }
    return { eligible: true, repoRoot, repoName: path.basename(repoRoot) };
  }

  private branchExists(repoRoot: string, branch: string): boolean {
    const res = this.git(['-C', repoRoot, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`]);
    return res.ok;
  }

  private uniqueId(): string {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const id = sanitizeDirName(this.randomId()).toLowerCase().slice(0, 6);
      if (!/^[a-z0-9]{6}$/.test(id)) continue;
      if (this.records.some((r) => r.id === id)) continue;
      return id;
    }
    return generateWorktreeId();
  }

  private uniqueName(repoRoot: string, base: string, id: string): string {
    let name = base || id;
    for (let n = 1; n < 100; n += 1) {
      const candidate = n === 1 ? name : `${name}-${n}`;
      const branch = `${WORKTREE_BRANCH_PREFIX}${candidate}`;
      const taken = this.records.some((r) => r.status === 'active' && samePath(r.repoPath, repoRoot) && r.branch === branch);
      if (!taken && !this.branchExists(repoRoot, branch)) return candidate;
    }
    return `${name}-${id}`;
  }

  private resolveBase(repoRoot: string, doFetch: boolean): { baseRef: string; fetchWarning?: string } {
    let fetchWarning: string | undefined;
    const remotes = this.git(['-C', repoRoot, 'remote']).stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (doFetch && remotes.length > 0) {
      const fetched = this.git(['-C', repoRoot, 'fetch', '--all', '--prune'], { timeoutMs: 45_000 });
      if (!fetched.ok) fetchWarning = (fetched.stderr || fetched.error || 'git fetch failed').trim().split(/\r?\n/)[0];
    }
    let baseRef = 'HEAD';
    if (doFetch && remotes.length > 0) {
      const upstream = this.git(['-C', repoRoot, 'rev-parse', '--verify', '@{u}^{commit}']);
      if (upstream.ok && upstream.stdout.trim()) baseRef = upstream.stdout.trim();
    }
    const sha = this.git(['-C', repoRoot, 'rev-parse', '--verify', `${baseRef}^{commit}`]);
    if (!sha.ok) throw new WorktreeError('gitErrorNoCommits', 'Repository has no commits yet');
    return { baseRef: sha.stdout.trim(), fetchWarning };
  }

  public createWorktree(input: WorktreeCreateInput): WorktreeCreateResult {
    const eligibility = this.checkEligibility(input.repoPath);
    if (!eligibility.eligible || !eligibility.repoRoot) {
      if (eligibility.reason === 'noCommits') throw new WorktreeError('gitErrorNoCommits', eligibility.message ?? 'Repository has no commits yet');
      throw new WorktreeError('gitErrorNotGit', eligibility.message ?? 'Workspace is not a git repository');
    }
    const repoRoot = eligibility.repoRoot;
    const settings = this.getSettings();
    const { baseRef, fetchWarning } = this.resolveBase(repoRoot, settings.fetchUpstream !== false);
    const id = this.uniqueId();
    const baseName = sanitizeWorktreeName(input.name);
    const name = this.uniqueName(repoRoot, baseName, id);
    const branch = `${WORKTREE_BRANCH_PREFIX}${name}`;
    fs.mkdirSync(this.rootDir, { recursive: true });
    let target = path.join(this.rootDir, `${sanitizeDirName(path.basename(repoRoot))}-${id}`);
    let guard = 0;
    while (fs.existsSync(target) && guard < 5) {
      guard += 1;
      target = path.join(this.rootDir, `${sanitizeDirName(path.basename(repoRoot))}-${this.uniqueId()}`);
    }
    const added = this.git(['-C', repoRoot, 'worktree', 'add', '-b', branch, target, baseRef]);
    if (!added.ok) {
      throw new WorktreeError('gitErrorAddFailed', (added.stderr || added.error || 'git worktree add failed').trim().split(/\r?\n/)[0]);
    }
    const record: WorktreeRecord = {
      id,
      repoPath: repoRoot,
      path: target,
      branch,
      name,
      taskId: input.taskId ?? null,
      createdAt: this.isoNow(),
      backupRef: null,
      patchPath: null,
      baseRef,
      status: 'active',
    };
    this.records.push(record);
    this.saveManifest();
    return { record, ...(fetchWarning ? { fetchWarning } : {}) };
  }

  public attachTask(id: string, taskId: string): WorktreeRecord | null {
    const rec = this.recordFor(id);
    if (!rec) return null;
    rec.taskId = taskId;
    this.saveManifest();
    return rec;
  }

  public list(): WorktreeSnapshot {
    return { worktrees: [...this.records], root: this.rootDir };
  }

  public getById(id: string): WorktreeRecord | null {
    return this.recordFor(id) ?? null;
  }

  private isLocked(record: WorktreeRecord): boolean {
    const res = this.git(['-C', this.repoOf(record), 'worktree', 'list', '--porcelain']);
    if (!res.ok) return false;
    for (const block of res.stdout.split(/\r?\n\r?\n/)) {
      const lines = block.split(/\r?\n/);
      const wt = lines.find((l) => l.startsWith('worktree '))?.slice('worktree '.length).trim();
      if (wt && samePath(wt, record.path) && lines.some((l) => l === 'locked' || l.startsWith('locked '))) return true;
    }
    return false;
  }

  private isDirty(record: WorktreeRecord): boolean {
    if (!fs.existsSync(record.path)) return false;
    const res = this.git(['-C', record.path, 'status', '--porcelain']);
    return res.ok && res.stdout.trim().length > 0;
  }

  private writeBackup(record: WorktreeRecord): { backupRef: string; patchPath: string } {
    const stage = this.git(['-C', record.path, 'add', '-A']);
    if (!stage.ok) throw new WorktreeError('gitErrorRemoveFailed', (stage.stderr || 'git add failed').trim().split(/\r?\n/)[0]);
    const patch = this.git(['-C', record.path, 'diff', '--cached', '--binary', 'HEAD']);
    if (!patch.ok) throw new WorktreeError('gitErrorRemoveFailed', (patch.stderr || 'git diff failed').trim().split(/\r?\n/)[0]);
    fs.mkdirSync(this.backupDir, { recursive: true });
    const patchPath = path.join(this.backupDir, `${record.id}.patch`);
    writeUtf8NoBomAtomic(patchPath, patch.stdout);
    const tree = this.gitStrict(['-C', record.path, 'write-tree'], 'gitErrorRemoveFailed', 'git write-tree failed');
    const commit = this.gitStrict(
      ['-C', record.path, 'commit-tree', tree.trim(), '-p', 'HEAD', '-m', `Skein backup ${record.id} (${record.branch})`],
      'gitErrorRemoveFailed',
      'git commit-tree failed',
    );
    const backupRef = `${WORKTREE_REF_PREFIX}${record.id}`;
    this.gitStrict(['-C', this.repoOf(record), 'update-ref', backupRef, commit.trim()], 'gitErrorRemoveFailed', 'git update-ref failed');
    return { backupRef, patchPath };
  }

  private resolveTarget(input: WorktreeDeleteInput): WorktreeRecord {
    if (input.id) {
      const rec = this.recordFor(String(input.id));
      return this.assertManaged(rec);
    }
    if (input.path) {
      const wanted = path.resolve(String(input.path));
      const rec = this.records.find((r) => r.status === 'active' && samePath(r.path, wanted));
      return this.assertManaged(rec);
    }
    throw new WorktreeError('WORKTREE_NOT_MANAGED', 'No worktree id or path given');
  }

  public removeWorktree(input: WorktreeDeleteInput): WorktreeDeleteResult {
    const record = this.resolveTarget(input);
    if (record.status !== 'active') throw new WorktreeError('WORKTREE_NOT_FOUND', 'Worktree is already removed');
    if (!fs.existsSync(record.path)) {
      // The folder is already gone: clean up git metadata and the manifest entry.
      this.git(['-C', this.repoOf(record), 'worktree', 'prune']);
      this.git(['-C', this.repoOf(record), 'branch', '-D', record.branch]);
      this.records = this.records.filter((r) => r.id !== record.id);
      this.saveManifest();
      return { record: { ...record, status: 'removed', removedAt: this.isoNow() }, backedUp: false };
    }
    if (this.isLocked(record)) {
      throw new WorktreeError('WORKTREE_LOCKED', 'Worktree is locked; unlock it with git worktree unlock first');
    }
    const dirty = this.isDirty(record);
    if (dirty && !input.backup) {
      throw new WorktreeError('WORKTREE_DIRTY', 'Worktree has uncommitted changes');
    }
    let backedUp = false;
    // "Back up and delete" and auto-cleanup always leave a backup (ref + patch) so Restore works even when clean.
    if (input.backup) {
      const backup = this.writeBackup(record);
      record.backupRef = backup.backupRef;
      record.patchPath = backup.patchPath;
      backedUp = true;
    }
    const removed = this.git(['-C', this.repoOf(record), 'worktree', 'remove', '--force', record.path]);
    if (!removed.ok) {
      const rawDetail = (removed.stderr || removed.error || '').trim();
      if (/\bis locked\b/i.test(rawDetail)) throw new WorktreeError('WORKTREE_LOCKED', 'Worktree is locked');
      // Fallback: folder removal + prune; still only inside the managed root (assertManaged above).
      // Windows may hold the folder briefly (indexer, antivirus, a just-closed shell): retry before giving up.
      let lastFsError = '';
      for (let attempt = 0; attempt < 8 && fs.existsSync(record.path); attempt += 1) {
        try {
          fs.rmSync(record.path, { recursive: true, force: true, maxRetries: 4, retryDelay: 120 });
        } catch (err) {
          lastFsError = err instanceof Error ? err.message : String(err);
        }
        if (fs.existsSync(record.path)) {
          try {
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150 * (attempt + 1));
          } catch {
            // SharedArrayBuffer unavailable: next rmSync still retries
          }
        }
      }
      this.git(['-C', this.repoOf(record), 'worktree', 'prune']);
      if (fs.existsSync(record.path)) {
        // On Windows a running shell/session may keep the now-empty folder as its working directory:
        // the folder stays empty until that process exits (git worktree add later reuses an empty folder).
        let leftover: string[];
        try {
          leftover = fs.readdirSync(record.path);
        } catch {
          leftover = ['<unreadable>'];
        }
        if (leftover.length > 0) {
          const first = rawDetail.split(/\r?\n/)[0] || lastFsError || 'git worktree remove failed';
          throw new WorktreeError('gitErrorRemoveFailed', first);
        }
      }
    }
    this.git(['-C', this.repoOf(record), 'branch', '-D', record.branch]);
    if (backedUp) {
      record.status = 'removed';
      record.removedAt = this.isoNow();
    } else {
      this.records = this.records.filter((r) => r.id !== record.id);
    }
    this.saveManifest();
    return { record, backedUp };
  }

  public restoreWorktree(id: string): WorktreeRecord {
    const record = this.assertManaged(this.recordFor(String(id)));
    if (record.status !== 'removed') throw new WorktreeError('WORKTREE_NOT_FOUND', 'Worktree is not removed');
    const hasRef = Boolean(record.backupRef);
    const hasPatch = Boolean(record.patchPath && fs.existsSync(record.patchPath) && fs.statSync(record.patchPath).size > 0);
    if (!hasRef && !hasPatch) throw new WorktreeError('WORKTREE_NO_BACKUP', 'No backup exists for this worktree');
    const eligibility = this.checkEligibility(record.repoPath);
    if (!eligibility.eligible || !eligibility.repoRoot) {
      throw new WorktreeError('gitErrorNotGit', 'Repository is not available');
    }
    if (fs.existsSync(record.path)) {
      // An empty leftover folder (a process still holds it as cwd) can be reused by git worktree add.
      let empty: boolean;
      try {
        empty = fs.statSync(record.path).isDirectory() && fs.readdirSync(record.path).length === 0;
      } catch {
        empty = false;
      }
      if (!empty) throw new WorktreeError('WORKTREE_TARGET_EXISTS', 'The worktree folder already exists');
    }
    const repoRoot = eligibility.repoRoot;
    let branch = record.branch;
    for (let n = 2; this.branchExists(repoRoot, branch); n += 1) {
      branch = `${record.branch}-${n}`;
    }
    let refCommit: string | null = null;
    if (hasRef && record.backupRef) {
      const check = this.git(['-C', repoRoot, 'rev-parse', '--verify', `${record.backupRef}^{commit}`]);
      if (check.ok && check.stdout.trim()) refCommit = check.stdout.trim();
    }
    const baseRes = record.baseRef ? this.git(['-C', repoRoot, 'rev-parse', '--verify', `${record.baseRef}^{commit}`]) : { ok: false, stdout: '' };
    const baseCommit = baseRes.ok && baseRes.stdout.trim() ? baseRes.stdout.trim() : null;
    const startPoint = refCommit ?? baseCommit ?? 'HEAD';
    fs.mkdirSync(path.dirname(record.path), { recursive: true });
    const added = this.git(['-C', repoRoot, 'worktree', 'add', '-b', branch, record.path, startPoint]);
    if (!added.ok) {
      throw new WorktreeError('gitErrorRestoreFailed', (added.stderr || added.error || 'git worktree add failed').trim().split(/\r?\n/)[0]);
    }
    if (!refCommit && hasPatch && record.patchPath) {
      const applied = this.git(['-C', record.path, 'apply', '--whitespace=nowarn', record.patchPath]);
      if (!applied.ok) {
        this.git(['-C', repoRoot, 'worktree', 'remove', '--force', record.path]);
        this.git(['-C', repoRoot, 'branch', '-D', branch]);
        throw new WorktreeError('gitErrorRestoreFailed', (applied.stderr || applied.error || 'git apply failed').trim().split(/\r?\n/)[0]);
      }
    }
    const restoredHead = this.git(['-C', record.path, 'rev-parse', 'HEAD']);
    if (restoredHead.ok && restoredHead.stdout.trim()) record.baseRef = restoredHead.stdout.trim();
    record.branch = branch;
    record.status = 'active';
    record.removedAt = null;
    record.restoredAt = this.isoNow();
    this.saveManifest();
    return record;
  }

  public revealPath(id: string): string | null {
    const rec = this.recordFor(String(id));
    if (!rec) return null;
    if (!isInsideDir(this.rootDir, path.resolve(rec.path))) return null;
    return fs.existsSync(rec.path) ? rec.path : null;
  }

  /**
   * Auto-cleanup: over-limit repositories lose their oldest worktrees that have no active task
   * (backed up when dirty). With autoDelete on, worktrees of archived/deleted tasks go even under the limit.
   */
  public cleanup(opts: { repoPath?: string; limit?: number; autoDelete?: boolean; isTaskActive?: (taskId: string) => boolean } = {}): WorktreeRecord[] {
    const settings = this.getSettings();
    const limit = Math.max(1, Number(opts.limit ?? settings.limit ?? WORKTREE_DEFAULT_LIMIT) || WORKTREE_DEFAULT_LIMIT);
    const autoDelete = opts.autoDelete ?? settings.autoDelete === true;
    const taskActive = opts.isTaskActive ?? this.isTaskActive;
    const removed: WorktreeRecord[] = [];
    const repos = [...new Set(this.records.filter((r) => r.status === 'active').map((r) => path.resolve(r.repoPath)))];
    for (const repo of repos) {
      if (opts.repoPath && !samePath(opts.repoPath, repo)) continue;
      const active = this.records
        .filter((r) => r.status === 'active' && samePath(r.repoPath, repo))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const isIdle = (r: WorktreeRecord) => !r.taskId || !taskActive(r.taskId);
      const candidates = active.filter(isIdle);
      const drop = new Set<string>();
      if (autoDelete) {
        for (const c of candidates) if (c.taskId) drop.add(c.id);
      }
      let remaining = active.length - [...drop].length;
      for (const c of candidates) {
        if (remaining <= limit) break;
        if (drop.has(c.id)) continue;
        drop.add(c.id);
        remaining -= 1;
      }
      for (const r of active) {
        if (!drop.has(r.id)) continue;
        try {
          const res = this.removeWorktree({ id: r.id, backup: true });
          removed.push(res.record);
        } catch {
          // A locked or already-moved worktree stays in the manifest and is reported next time.
        }
      }
    }
    return removed;
  }
}
