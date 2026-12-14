export const UI_ARTIFACT_DIR: string;
export const MAX_HTML_BYTES: number;
export const MAX_STATE_BYTES: number;
export const UI_MARKER_PREFIX: string;

export interface UiArtifactMeta {
  id: string;
  title: string;
  path: string;
  statePath: string;
  allowedTools: string[];
  text: string;
}

export interface UiArtifactRecord {
  id: string;
  title: string;
  htmlPath: string;
  state: unknown;
  allowedTools: string[];
  updatedAt: string;
}

export function sanitizeArtifactId(raw: unknown): string;
export function filterAllowedTools(rawList: unknown): string[];
export function artifactPaths(
  workspaceDir: string,
  id: unknown,
): { safeId: string; baseDir: string; htmlPath: string; statePath: string };
export function readArtifactStateFile(statePath: string): UiArtifactRecord | null;
export function createUiArtifact(
  args: {
    id?: string;
    title: string;
    html: string;
    allowedTools?: string[];
    initialState?: unknown;
  },
  opts: { baseDir: string },
): UiArtifactMeta;
export function updateUiArtifact(
  args: {
    id: string;
    title?: string;
    html?: string;
    state?: unknown;
    allowedTools?: string[];
  },
  opts: { baseDir: string },
): UiArtifactMeta & { state: unknown };
export function saveUiState(
  args: { id: string; state: unknown },
  opts: { baseDir: string },
): UiArtifactRecord;
export function getUiState(args: { id: string }, opts: { baseDir: string }): UiArtifactRecord;
