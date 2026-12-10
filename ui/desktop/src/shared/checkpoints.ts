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
  safetyCheckpointId: string | null;
}
