import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DIFF_FILE_LIMIT,
  parseTurnChanges,
  sortTurnChanges,
  type CheckpointRecord,
  type CheckpointRestoreResult,
  type TurnChanges,
  type TurnFileChange,
  type TurnFileDiff,
} from '../shared/checkpoints';
import { writeUtf8NoBom } from './providerConfig';

export const MAX_CHECKPOINTS_PER_SESSION = 50;
export const CHECKPOINT_DEBOUNCE_MS = 3000;
const MAX_LISTED_FILES = 200;

const SHADOW_EXCLUDES = [
  '.env',
  '.env.*',
  '.env*',
  '**/.env',
  '**/.env.*',
  'node_modules/',
  '.git/',
  '*.sqlite',
  '*.sqlite-wal',
  '*.sqlite-shm',
];

const GIT_IDENTITY = {
  GIT_AUTHOR_NAME: 'Skein Checkpoints',
  GIT_AUTHOR_EMAIL: 'checkpoints@skein.local',
  GIT_COMMITTER_NAME: 'Skein Checkpoints',
  GIT_COMMITTER_EMAIL: 'checkpoints@skein.local',
};

interface SessionFile {
  cwd: string;
  checkpoints: CheckpointRecord[];
  /** Checkpoint taken right before the latest prompt: the base of the turn's diff review. */
  turnBaseId?: string;
}

export interface CheckpointsHostOptions {
  dataDir: string;
  now?: () => number;
  debounceMs?: number;
  gitBinary?: string;
}

/**
 * Per-session shadow git repository (GIT_DIR under dataDir, GIT_WORK_TREE = session cwd).
 * The project's own .git is never read or written.
 */
export class CheckpointsHost {
  private readonly root: string;
  private readonly now: () => number;
  private readonly debounceMs: number;
  private readonly git: string;
  private readonly lastSnapshotAt = new Map<string, number>();
  private readonly chains = new Map<string, Promise<unknown>>();

  constructor(opts: CheckpointsHostOptions) {
    this.root = path.join(opts.dataDir, 'checkpoints');
    this.now = opts.now ?? Date.now;
    this.debounceMs = opts.debounceMs ?? CHECKPOINT_DEBOUNCE_MS;
    this.git = opts.gitBinary ?? 'git';
  }

  private gitProbe: Promise<{ available: boolean; version?: string; error?: string }> | null = null;

  /** S25 reliability: checkpoints need git; without it the UI says so instead of an empty list. */
  public gitStatus(): Promise<{ available: boolean; version?: string; error?: string }> {
    if (!this.gitProbe) {
      this.gitProbe = new Promise((resolve) => {
        execFile(this.git, ['--version'], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
          if (err) resolve({ available: false, error: (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'git not found' : err.message });
          else resolve({ available: true, version: String(stdout).trim() });
        });
      });
    }
    return this.gitProbe;
  }

  public static isSafeWorkTree(cwd: string): boolean {
    if (!cwd || !fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) return false;
    const resolved = path.resolve(cwd).toLowerCase();
    const home = path.resolve(os.homedir()).toLowerCase();
    if (resolved === home) return false;
    if (path.parse(resolved).root === resolved || path.parse(resolved).root === `${resolved}\\`) return false;
    return true;
  }

  public list(sessionId: string): CheckpointRecord[] {
    return [...this.readSession(sessionId).checkpoints].reverse();
  }

  /**
   * Takes a snapshot unless one was taken for this session less than debounceMs ago
   * (force skips the debounce) or nothing changed since the previous snapshot.
   */
  public snapshot(
    sessionId: string,
    cwd: string,
    reason: string,
    opts: { force?: boolean } = {},
  ): Promise<CheckpointRecord | null> {
    const t = this.now();
    const last = this.lastSnapshotAt.get(sessionId);
    if (!opts.force && last !== undefined && t - last < this.debounceMs) return Promise.resolve(null);
    if (!CheckpointsHost.isSafeWorkTree(cwd)) return Promise.resolve(null);
    this.lastSnapshotAt.set(sessionId, t);
    return this.enqueue(sessionId, () => this.doSnapshot(sessionId, cwd, reason));
  }

  public restore(sessionId: string, checkpointId: string): Promise<CheckpointRestoreResult> {
    return this.enqueue(sessionId, async () => {
      const state = this.readSession(sessionId);
      const cp = state.checkpoints.find((c) => c.id === checkpointId);
      if (!cp) throw new Error(`Checkpoint not found: ${checkpointId}`);
      if (!CheckpointsHost.isSafeWorkTree(state.cwd)) throw new Error(`Workspace not available: ${state.cwd}`);
      const safety = await this.doSnapshot(sessionId, state.cwd, `Before restore to ${cp.label}`);
      const env = this.env(sessionId, state.cwd);
      const tracked = (await this.run(env, ['ls-tree', '-r', '--name-only', cp.commit])).split('\n').filter(Boolean);
      // Restore v2: files that exist now but not in the checkpoint were created after it; they go too.
      const latest = this.readSession(sessionId).checkpoints.slice(-1)[0];
      let added: string[] = [];
      if (latest && latest.commit !== cp.commit) {
        added = (await this.run(env, ['diff', '--name-only', '-z', '--no-renames', '--diff-filter=A', cp.commit, latest.commit]))
          .split('\0')
          .filter(Boolean);
      }
      if (tracked.length > 0) {
        await this.run(env, ['checkout', cp.commit, '--', '.']);
      }
      let removed = 0;
      for (const rel of added) {
        try {
          const file = this.safeRel(state.cwd, rel);
          await fs.promises.rm(path.join(state.cwd, file), { force: true });
          removed += 1;
        } catch {
          // outside the folder or already gone
        }
      }
      return {
        checkpointId: cp.id,
        restoredFiles: tracked.length,
        removedFiles: removed,
        skippedPatterns: ['.env*', 'node_modules/', '.git/', '*.sqlite'],
        safetyCheckpointId: safety?.id ?? null,
      };
    });
  }

  /** Forced snapshot before a prompt; the newest checkpoint (new or unchanged) becomes the turn base. */
  public markTurnBase(sessionId: string, cwd: string): Promise<CheckpointRecord | null> {
    if (!CheckpointsHost.isSafeWorkTree(cwd)) return Promise.resolve(null);
    this.lastSnapshotAt.set(sessionId, this.now());
    return this.enqueue(sessionId, async () => {
      await this.doSnapshot(sessionId, cwd, 'Before prompt');
      const state = this.readSession(sessionId);
      const base = state.checkpoints[state.checkpoints.length - 1];
      if (!base) return null;
      state.turnBaseId = base.id;
      this.writeSession(sessionId, state);
      return base;
    });
  }

  private turnBase(sessionId: string): { state: SessionFile; base: CheckpointRecord } | null {
    const state = this.readSession(sessionId);
    const base = state.checkpoints.find((c) => c.id === state.turnBaseId);
    if (!base || !CheckpointsHost.isSafeWorkTree(state.cwd)) return null;
    return { state, base };
  }

  /** Files that differ between the turn base and the working tree now. */
  public turnChanges(sessionId: string): Promise<TurnChanges> {
    return this.enqueue(sessionId, async () => {
      const tb = this.turnBase(sessionId);
      if (!tb) return { sessionId, baseCheckpointId: null, baseLabel: null, files: [] };
      const env = await this.ensureRepo(sessionId, tb.state.cwd);
      await this.run(env, ['add', '-A', '--ignore-errors', '.']).catch(() => this.run(env, ['add', '-A', '.']));
      const numstat = await this.run(env, ['diff', '--cached', '--numstat', '-z', '--no-renames', tb.base.commit]);
      const names = await this.run(env, ['diff', '--cached', '--name-status', '-z', '--no-renames', tb.base.commit]);
      const rows = parseTurnChanges(numstat, names);
      const files: TurnFileChange[] = [];
      for (const r of rows) {
        const abs = path.join(tb.state.cwd, r.path);
        let mtimeMs = this.now();
        let size = 0;
        try {
          const st = fs.statSync(abs);
          mtimeMs = st.mtimeMs;
          size = st.size;
        } catch {
          // deleted
        }
        const baseSize = r.status === 'added' ? 0 : await this.blobSize(env, tb.base.commit, r.path);
        files.push({ ...r, mtimeMs: Math.round(mtimeMs), large: !r.binary && Math.max(size, baseSize) > DIFF_FILE_LIMIT });
      }
      return { sessionId, baseCheckpointId: tb.base.id, baseLabel: tb.base.label, files: sortTurnChanges(files) };
    });
  }

  public fileDiff(sessionId: string, relPath: string): Promise<TurnFileDiff> {
    return this.enqueue(sessionId, async () => {
      const tb = this.turnBase(sessionId);
      if (!tb) throw new Error('No turn to review');
      const file = this.safeRel(tb.state.cwd, relPath);
      const env = await this.ensureRepo(sessionId, tb.state.cwd);
      await this.run(env, ['add', '-A', '--ignore-errors', '--', file]).catch(() => undefined);
      const [row] = parseTurnChanges(
        await this.run(env, ['diff', '--cached', '--numstat', '-z', '--no-renames', tb.base.commit, '--', file]),
        await this.run(env, ['diff', '--cached', '--name-status', '-z', '--no-renames', tb.base.commit, '--', file]),
      );
      if (!row) return { path: file, status: 'modified', unavailable: null, diff: '' };
      if (row.binary) return { path: file, status: row.status, unavailable: 'binary', diff: '' };
      let size = 0;
      try {
        size = fs.statSync(path.join(tb.state.cwd, file)).size;
      } catch {
        // deleted
      }
      const baseSize = row.status === 'added' ? 0 : await this.blobSize(env, tb.base.commit, file);
      if (Math.max(size, baseSize) > DIFF_FILE_LIMIT) return { path: file, status: row.status, unavailable: 'large', diff: '' };
      const diff = await this.run(env, ['diff', '--cached', '--no-color', '--no-renames', '-U3', tb.base.commit, '--', file]);
      return { path: file, status: row.status, unavailable: null, diff };
    });
  }

  /** Puts one file back to the turn base: restores modified/deleted files, removes added ones. */
  public rejectFile(sessionId: string, relPath: string): Promise<{ path: string; action: 'restored' | 'removed' }> {
    return this.enqueue(sessionId, () => this.doRejectFile(sessionId, relPath));
  }

  public rejectAll(sessionId: string, relPaths: string[]): Promise<Array<{ path: string; action: 'restored' | 'removed' }>> {
    return this.enqueue(sessionId, async () => {
      const out: Array<{ path: string; action: 'restored' | 'removed' }> = [];
      for (const p of relPaths) out.push(await this.doRejectFile(sessionId, p));
      return out;
    });
  }

  private async doRejectFile(sessionId: string, relPath: string): Promise<{ path: string; action: 'restored' | 'removed' }> {
    const tb = this.turnBase(sessionId);
    if (!tb) throw new Error('No turn to review');
    const file = this.safeRel(tb.state.cwd, relPath);
    const env = await this.ensureRepo(sessionId, tb.state.cwd);
    const inBase = (await this.run(env, ['ls-tree', '--name-only', tb.base.commit, '--', file])).trim() !== '';
    if (inBase) {
      await this.run(env, ['checkout', tb.base.commit, '--', file]);
      return { path: file, action: 'restored' };
    }
    await fs.promises.rm(path.join(tb.state.cwd, file), { force: true });
    await this.run(env, ['rm', '--cached', '--quiet', '--ignore-unmatch', '--', file]).catch(() => undefined);
    return { path: file, action: 'removed' };
  }

  private safeRel(cwd: string, relPath: string): string {
    const abs = path.resolve(cwd, relPath);
    const rel = path.relative(path.resolve(cwd), abs);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`Path is outside the task folder: ${relPath}`);
    return rel.replace(/\\/g, '/');
  }

  private async blobSize(env: NodeJS.ProcessEnv, commit: string, file: string): Promise<number> {
    try {
      return Number((await this.run(env, ['cat-file', '-s', `${commit}:${file}`])).trim()) || 0;
    } catch {
      return 0;
    }
  }

  /**
   * Drops a session's checkpoints. Waits for a snapshot still running for that session (its git
   * process holds files open on Windows) and retries the delete; never throws, so deleting the
   * session itself cannot fail because of checkpoints.
   */
  public async forget(sessionId: string): Promise<boolean> {
    await this.chains.get(sessionId)?.catch(() => undefined);
    this.lastSnapshotAt.delete(sessionId);
    this.chains.delete(sessionId);
    try {
      await fs.promises.rm(this.sessionDir(sessionId), {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 200,
      });
      return true;
    } catch (err) {
      console.warn('[checkpoints] could not remove checkpoints of', sessionId, err);
      return false;
    }
  }

  private enqueue<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.chains.get(sessionId) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.chains.set(
      sessionId,
      next.catch(() => undefined),
    );
    return next;
  }

  private sessionDir(sessionId: string): string {
    return path.join(this.root, sessionId.replace(/[^\w.-]/g, '_'));
  }

  private stateFile(sessionId: string): string {
    return path.join(this.sessionDir(sessionId), 'skein-checkpoints.json');
  }

  private readSession(sessionId: string): SessionFile {
    try {
      const raw = JSON.parse(fs.readFileSync(this.stateFile(sessionId), 'utf8')) as SessionFile;
      return {
        cwd: raw.cwd ?? '',
        checkpoints: Array.isArray(raw.checkpoints) ? raw.checkpoints : [],
        ...(typeof raw.turnBaseId === 'string' ? { turnBaseId: raw.turnBaseId } : {}),
      };
    } catch {
      return { cwd: '', checkpoints: [] };
    }
  }

  private writeSession(sessionId: string, state: SessionFile): void {
    const file = this.stateFile(sessionId);
    const tmp = `${file}.tmp`;
    writeUtf8NoBom(tmp, `${JSON.stringify(state, null, 2)}\n`);
    fs.renameSync(tmp, file);
  }

  private env(sessionId: string, cwd: string): NodeJS.ProcessEnv {
    const gitDir = path.join(this.sessionDir(sessionId), 'git');
    return {
      ...process.env,
      ...GIT_IDENTITY,
      GIT_DIR: gitDir,
      GIT_WORK_TREE: path.resolve(cwd),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_TERMINAL_PROMPT: '0',
    };
  }

  private run(env: NodeJS.ProcessEnv, args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile(
        this.git,
        ['-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', '-c', 'core.longpaths=true', ...args],
        { env, cwd: env.GIT_WORK_TREE, windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
        (err, stdout, stderr) => {
          if (err) reject(new Error(`git ${args[0]} failed: ${String(stderr || err.message).trim()}`));
          else resolve(stdout);
        },
      );
    });
  }

  private async ensureRepo(sessionId: string, cwd: string): Promise<NodeJS.ProcessEnv> {
    const env = this.env(sessionId, cwd);
    const gitDir = env.GIT_DIR as string;
    if (!fs.existsSync(path.join(gitDir, 'HEAD'))) {
      fs.mkdirSync(gitDir, { recursive: true });
      await this.run(env, ['init', '--quiet']);
    }
    fs.mkdirSync(path.join(gitDir, 'info'), { recursive: true });
    writeUtf8NoBom(path.join(gitDir, 'info', 'exclude'), `${SHADOW_EXCLUDES.join('\n')}\n`);
    return env;
  }

  private async doSnapshot(sessionId: string, cwd: string, reason: string): Promise<CheckpointRecord | null> {
    const env = await this.ensureRepo(sessionId, cwd);
    const state = this.readSession(sessionId);
    state.cwd = path.resolve(cwd);
    await this.run(env, ['add', '-A', '--ignore-errors', '.']).catch(() => this.run(env, ['add', '-A', '.']));
    const tree = (await this.run(env, ['write-tree'])).trim();
    const prev = state.checkpoints[state.checkpoints.length - 1];
    if (prev && prev.tree === tree) return null;

    const commitArgs = ['commit-tree', tree, '-m', reason];
    if (prev) commitArgs.push('-p', prev.commit);
    const listArgs = prev ? ['diff-tree', '-r', '--name-only', prev.tree, tree] : ['ls-tree', '-r', '--name-only', tree];
    // The prompt waits for this snapshot and every git start is slow on Windows, so independent steps overlap.
    const [commitOut, listOut] = await Promise.all([this.run(env, commitArgs), this.run(env, listArgs)]);
    const commit = commitOut.trim();
    const changed = listOut.split('\n').filter(Boolean);

    const createdAt = new Date(this.now()).toISOString();
    const record: CheckpointRecord = {
      id: `cp_${crypto.randomBytes(6).toString('hex')}`,
      sessionId,
      commit,
      tree,
      reason,
      createdAt,
      label: `${new Date(this.now()).toLocaleTimeString('en-GB', { hour12: false })} · ${reason}`,
      fileCount: changed.length,
      files: changed.slice(0, MAX_LISTED_FILES),
      initial: !prev,
    };
    state.checkpoints.push(record);
    const dropped = state.checkpoints.splice(0, Math.max(0, state.checkpoints.length - MAX_CHECKPOINTS_PER_SESSION));
    await Promise.all([
      this.run(env, ['update-ref', `refs/skein/${record.id}`, commit]),
      ...dropped.map((cp) => this.run(env, ['update-ref', '-d', `refs/skein/${cp.id}`]).catch(() => undefined)),
    ]);
    this.writeSession(sessionId, state);
    return record;
  }
}
