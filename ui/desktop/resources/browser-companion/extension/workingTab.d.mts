export const WORKING_TAB_TTL_MS: number;
export const TARGET_STATE_KEY: string;
export const DEFAULT_TARGET_KEY: string;

export interface WorkingTab {
  current(): number;
  use(id: number | undefined): void;
  forget(id?: number): void;
}

export interface TargetEntry {
  targetTabId: number;
  windowId: number | null;
  frameId: number;
  documentId: string;
  snapshotVersion: number;
  pendingPlan: Record<string, unknown> | null;
  origin: string;
  attachedAt: number;
}

export type TargetStateMap = Record<string, TargetEntry>;

export function createWorkingTab(options?: { ttlMs?: number; now?: () => number }): WorkingTab;
export function userIsWatching(workingTabId: number, frontTabId: number | undefined): boolean;
export function actionNotes(outcome?: { coveredBy?: string; moved?: boolean }): string[];
export function isNewTabUrl(rawUrl: string | undefined | null): boolean;
export function createTargetState(): TargetStateMap;
export function sanitizeTargetEntry(raw: unknown): TargetEntry | null;
export function sanitizeTargetState(raw: unknown): TargetStateMap;
export function getTarget(state: TargetStateMap | null | undefined, taskKey?: string): TargetEntry | null;
export function bindTarget(
  state: TargetStateMap | null | undefined,
  taskKey: string | undefined,
  patch: Partial<TargetEntry>,
): TargetStateMap;
export function updateTargetDocument(
  state: TargetStateMap | null | undefined,
  taskKey: string | undefined,
  patch: Partial<TargetEntry>,
): TargetStateMap;
export function detachTarget(state: TargetStateMap | null | undefined, taskKey?: string): TargetStateMap;
export function forgetRemovedTargetTab(state: TargetStateMap | null | undefined, tabId: number): TargetStateMap;
export function resolveTargetTabId(input: {
  explicitTabId?: unknown;
  boundTabId?: unknown;
  activeTabId?: unknown;
  allowActiveFallback?: boolean;
}): { tabId: number; source: 'explicit' | 'bound' | 'active' | 'none' };
