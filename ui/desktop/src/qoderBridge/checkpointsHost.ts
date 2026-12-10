import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CheckpointRecord, CheckpointRestoreResult } from '../shared/checkpoints';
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
      if (tracked.length > 0) {
        await this.run(env, ['checkout', cp.commit, '--', '.']);
      }
      return {
        checkpointId: cp.id,
        restoredFiles: tracked.length,
        safetyCheckpointId: safety?.id ?? null,
      };
    });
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
      return { cwd: raw.cwd ?? '', checkpoints: Array.isArray(raw.checkpoints) ? raw.checkpoints : [] };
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
    const commit = (await this.run(env, commitArgs)).trim();
    const diffArgs = prev
      ? ['diff-tree', '-r', '--name-only', '--no-commit-id', prev.commit, commit]
      : ['ls-tree', '-r', '--name-only', commit];
    const changed = (await this.run(env, diffArgs)).split('\n').filter(Boolean);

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
    await this.run(env, ['update-ref', `refs/skein/${record.id}`, commit]);
    state.checkpoints.push(record);
    while (state.checkpoints.length > MAX_CHECKPOINTS_PER_SESSION) {
      const dropped = state.checkpoints.shift();
      if (dropped) await this.run(env, ['update-ref', '-d', `refs/skein/${dropped.id}`]).catch(() => undefined);
    }
    this.writeSession(sessionId, state);
    return record;
  }
}
