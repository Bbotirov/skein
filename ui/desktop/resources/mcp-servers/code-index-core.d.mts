import type { DatabaseSync } from 'node:sqlite';

export interface CodeIndex {
  db: DatabaseSync;
  dbPath: string;
  root: string;
}
export interface IndexRunStats {
  added: number;
  updated: number;
  removed: number;
  skipped: number;
  total: number;
  durationMs: number;
}
export interface SearchHit {
  path: string;
  line: number;
  score: number;
  snippet: string;
}
export interface IndexStatus {
  root: string;
  dbPath: string;
  files: number;
  totalBytes: number;
  lastIndexedAt: string | null;
}
export interface SecretFinding {
  file: string;
  line: number;
  rule: string;
  severity: 'low' | 'medium' | 'high';
  preview: string;
}
export const MAX_FILE_BYTES: number;
export function indexDbPath(dataDir: string, root: string): string;
export function openIndex(dataDir: string, root: string): CodeIndex;
export function indexWorkspace(index: CodeIndex, opts?: { full?: boolean }): IndexRunStats;
export function buildFtsQuery(query: string): string;
export function searchIndex(index: CodeIndex, query: string, limit?: number): SearchHit[];
export function indexStatus(index: CodeIndex): IndexStatus;
export function scanSecrets(index: CodeIndex, limit?: number): SecretFinding[];
