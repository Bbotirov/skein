export type WorktreeStatus = 'active' | 'removed';

export interface WorktreeRecord {
  /** 6-character random id; also the suffix of the managed folder. */
  id: string;
  repoPath: string;
  path: string;
  branch: string;
  name: string;
  taskId: string | null;
  createdAt: string;
  backupRef: string | null;
  status: WorktreeStatus;
  /** Patch of the backed-up working tree (dirty delete / auto-cleanup), under <dataDir>/worktrees/backups. */
  patchPath?: string | null;
  /** Commit the worktree branched from (fallback when only the patch survives). */
  baseRef?: string | null;
  removedAt?: string | null;
  restoredAt?: string | null;
}

export interface WorktreeSnapshot {
  worktrees: WorktreeRecord[];
  root: string;
}

export interface WorktreeEligibility {
  eligible: boolean;
  reason?: 'notFound' | 'notGit' | 'noCommits';
  repoRoot?: string;
  repoName?: string;
  message?: string;
}

export interface WorktreeCreateInput {
  repoPath: string;
  name?: string;
  taskId?: string | null;
}

export interface WorktreeCreateResult {
  record: WorktreeRecord;
  fetchWarning?: string;
}

export interface WorktreeDeleteInput {
  id?: string;
  path?: string;
  backup?: boolean;
}

export interface WorktreeDeleteResult {
  record: WorktreeRecord;
  backedUp: boolean;
}

export type WorktreeOperation = 'createWorktree' | 'removeWorktree' | 'restoreWorktree' | 'deleteWorktree' | 'revealWorktree';

export type WorktreeErrorCode =
  | 'WORKTREE_LOCKED'
  | 'WORKTREE_NOT_MANAGED'
  | 'WORKTREE_DIRTY'
  | 'WORKTREE_NOT_FOUND'
  | 'WORKTREE_NO_BACKUP'
  | 'WORKTREE_TARGET_EXISTS'
  | 'gitErrorNotGit'
  | 'gitErrorNoCommits'
  | 'gitErrorNotFound'
  | 'gitErrorAddFailed'
  | 'gitErrorRemoveFailed'
  | 'gitErrorRestoreFailed';

export class WorktreeError extends Error {
  public readonly code: WorktreeErrorCode;
  constructor(code: WorktreeErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.code = code;
    this.name = 'WorktreeError';
  }
}

/** Reads the machine-readable prefix of a bridge error message (IPC keeps only the message). */
export function worktreeErrorCode(message: string | null | undefined): WorktreeErrorCode | null {
  const m = /^(WORKTREE_[A-Z_]+|gitError[A-Za-z]+):/.exec(String(message ?? '').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''));
  return m ? (m[1] as WorktreeErrorCode) : null;
}

export const WORKTREE_REF_PREFIX = 'refs/skein/backup/';
export const WORKTREE_BRANCH_PREFIX = 'skein/';
export const WORKTREE_ID_LENGTH = 6;
export const WORKTREE_DEFAULT_LIMIT = 15;
