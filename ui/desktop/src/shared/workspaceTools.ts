export interface WorkspaceFileEntry {
  name: string;
  /** Path relative to the workspace root, with forward slashes. */
  rel: string;
  kind: 'dir' | 'file';
  size: number;
}

export interface WorkspaceListResult {
  root: string;
  rel: string;
  entries: WorkspaceFileEntry[];
  /** Entries skipped by the ignore rules (.git, node_modules, out, dist, binaries). */
  ignored: number;
}

export interface WorkspaceSearchResult {
  root: string;
  query: string;
  hits: WorkspaceFileEntry[];
  truncated: boolean;
}

export type WorkspacePreview =
  | { kind: 'text'; rel: string; absPath: string; language: string; content: string; truncated: boolean; size: number }
  | { kind: 'image'; rel: string; absPath: string; dataUrl: string; size: number }
  | { kind: 'binary'; rel: string; absPath: string; size: number }
  | { kind: 'error'; rel: string; message: string };

export type TerminalShellProfile = 'default' | 'powershell' | 'cmd' | 'bash';

export interface TerminalCreateRequest {
  cwd?: string | null;
  cols: number;
  rows: number;
  profile?: TerminalShellProfile;
}

export interface TerminalInfo {
  id: string;
  pid: number;
  cwd: string;
  shell: string;
  title: string;
  /** false only when node-pty could not be loaded and the pipe fallback is used. */
  pty: boolean;
  profile?: TerminalShellProfile;
}

export interface TerminalDataEvent {
  id: string;
  data: string;
  seq: number;
}

export interface TerminalExitEvent {
  id: string;
  exitCode: number;
}
