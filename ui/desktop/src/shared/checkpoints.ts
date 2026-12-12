export interface CheckpointRecord {
  id: string;
  sessionId: string;
  commit: string;
  tree: string;
  reason: string;
  createdAt: string;
  label: string;
  fileCount: number;
  files: string[];
  initial: boolean;
}

export interface CheckpointRestoreResult {
  checkpointId: string;
  restoredFiles: number;
  /** S24-K restore v2: files created after the checkpoint, deleted on restore. */
  removedFiles: number;
  /** Paths that checkpoints never capture (.env*, node_modules, .git, sqlite): left as they are. */
  skippedPatterns: string[];
  safetyCheckpointId: string | null;
}

export type TurnChangeStatus = 'added' | 'modified' | 'deleted';

export interface TurnFileChange {
  path: string;
  status: TurnChangeStatus;
  additions: number;
  deletions: number;
  binary: boolean;
  large: boolean;
  mtimeMs: number;
}

export interface TurnChanges {
  sessionId: string;
  baseCheckpointId: string | null;
  baseLabel: string | null;
  files: TurnFileChange[];
}

export interface TurnFileDiff {
  path: string;
  status: TurnChangeStatus;
  unavailable: 'binary' | 'large' | null;
  diff: string;
}

/** Diffs over this size (bytes of either side) are not rendered. */
export const DIFF_FILE_LIMIT = 512 * 1024;

/** Parses `git diff --numstat -z --no-renames` + `--name-status -z` output into change rows. */
export function parseTurnChanges(numstatZ: string, nameStatusZ: string): Array<Omit<TurnFileChange, 'large' | 'mtimeMs'>> {
  const status = new Map<string, TurnChangeStatus>();
  const ns = nameStatusZ.split('\0').filter((x) => x.length > 0);
  for (let i = 0; i + 1 < ns.length; i += 2) {
    const code = ns[i][0];
    status.set(ns[i + 1], code === 'A' ? 'added' : code === 'D' ? 'deleted' : 'modified');
  }
  const out: Array<Omit<TurnFileChange, 'large' | 'mtimeMs'>> = [];
  for (const rec of numstatZ.split('\0')) {
    const m = /^(-|\d+)\t(-|\d+)\t(.+)$/s.exec(rec.replace(/^\n/, ''));
    if (!m) continue;
    const file = m[3];
    const binary = m[1] === '-' && m[2] === '-';
    out.push({
      path: file,
      status: status.get(file) ?? 'modified',
      additions: binary ? 0 : Number(m[1]),
      deletions: binary ? 0 : Number(m[2]),
      binary,
    });
  }
  return out;
}

/** Freshest first, then by path. */
export function sortTurnChanges(files: TurnFileChange[]): TurnFileChange[] {
  return [...files].sort((a, b) => b.mtimeMs - a.mtimeMs || a.path.localeCompare(b.path));
}
