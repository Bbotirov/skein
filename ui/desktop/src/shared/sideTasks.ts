import type { ThinkingEffort } from './settings';

export const SIDE_TASK_TTL_MS = 24 * 60 * 60 * 1000;
export const SIDE_TASK_MAX = 5;
export const SIDE_TASK_SELECTED_MESSAGE_MAX = 2000;
export const SIDE_TASK_RECAP_MAX_LINES = 4;

export type SideTaskErrorCode = 'SIDE_TASK_LIMIT' | 'SIDE_TASK_EXPIRED' | 'SIDE_TASK_NOT_FOUND' | 'SIDE_TASK_NOT_SIDE';

export function sideTaskErrorCode(message: string | null | undefined): SideTaskErrorCode | null {
  const m = /^(SIDE_TASK_[A-Z_]+):/.exec(
    String(message ?? '').replace(/^Error invoking remote method '[^']+': (Error: )?/, ''),
  );
  return m ? (m[1] as SideTaskErrorCode) : null;
}

export function sideTaskExpiresAt(createdAt: string | undefined | null): number {
  if (!createdAt) return Number.POSITIVE_INFINITY;
  const t = Date.parse(createdAt);
  if (!Number.isFinite(t)) return Number.POSITIVE_INFINITY;
  return t + SIDE_TASK_TTL_MS;
}

export function isSideTaskExpired(createdAt: string | undefined | null, now: number = Date.now()): boolean {
  return now >= sideTaskExpiresAt(createdAt);
}

export function sideTaskRemainingMs(createdAt: string | undefined | null, now: number = Date.now()): number {
  return Math.max(0, sideTaskExpiresAt(createdAt) - now);
}

export interface SideTaskLike {
  id: string;
  parentSessionId?: string | null;
  createdAt?: string;
  sideClosed?: boolean;
  sideTask?: boolean;
}

/** Side tasks of one parent, oldest first (tab order never jumps while streaming). */
export function sideTasksOfParent<T extends SideTaskLike>(tasks: T[], parentId: string | null | undefined): T[] {
  if (!parentId) return [];
  return tasks
    .filter((t) => t.sideTask && t.parentSessionId === parentId)
    .sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')));
}

/** Non-expired side tasks count toward the limit of 5, including recoverable closed ones. */
export function countOpenableSideTasks(tasks: Array<Pick<SideTaskLike, 'createdAt'>>, now: number = Date.now()): number {
  return tasks.filter((t) => !isSideTaskExpired(t.createdAt, now)).length;
}

export function canCreateSideTask(existing: Array<Pick<SideTaskLike, 'createdAt'>>, now: number = Date.now()): boolean {
  return countOpenableSideTasks(existing, now) < SIDE_TASK_MAX;
}

/** The side task a tab should show: its own id when it exists, is open and not expired; otherwise the main task. */
export function resolveActiveSideTask<T extends SideTaskLike>(
  sideTasks: T[],
  activeSideId: string | null | undefined,
  now: number = Date.now(),
): T | null {
  if (!activeSideId) return null;
  const found = sideTasks.find((t) => t.id === activeSideId);
  if (!found) return null;
  if (found.sideClosed) return null;
  if (isSideTaskExpired(found.createdAt, now)) return null;
  return found;
}

function clip(text: string, max: number): string {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

export function sideTaskTitleFrom(parentTitle: string, selectedMessage?: string | null): string {
  const source = selectedMessage?.trim() ? selectedMessage : parentTitle;
  const first = source.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? 'Side task';
  return `Side: ${clip(first.replace(/^#+\s*/, ''), 40)}`;
}

export interface SideTaskContextInput {
  parentTitle: string;
  recapLines?: string[];
  selectedMessage?: string | null;
}

/**
 * Inherited context of a side task: parent title + recap (+ the selected parent message).
 * The parent's full history is deliberately not copied — the side session starts with its own conversation.
 */
export function buildSideTaskContext(input: SideTaskContextInput): string {
  const lines: string[] = [];
  lines.push('You are working in a side task of a larger Skein task. This is a separate conversation: the parent task full history is intentionally not copied here.');
  lines.push(`Parent task: ${clip(input.parentTitle || 'Untitled task', 120)}`);
  const recap = (input.recapLines ?? []).map((l) => clip(l, 140)).filter(Boolean).slice(0, SIDE_TASK_RECAP_MAX_LINES);
  if (recap.length > 0) {
    lines.push('Parent recap:');
    for (const line of recap) lines.push(`- ${line}`);
  } else {
    lines.push('Parent recap: (no recap yet)');
  }
  const selected = (input.selectedMessage ?? '').trim();
  if (selected) {
    const clipped = selected.length > SIDE_TASK_SELECTED_MESSAGE_MAX ? `${selected.slice(0, SIDE_TASK_SELECTED_MESSAGE_MAX - 1)}…` : selected;
    lines.push('Selected message from the parent task:');
    lines.push('"""');
    lines.push(clipped);
    lines.push('"""');
  }
  lines.push('Answer in the language of the user. Keep the same workspace and permissions as the parent task; never widen them.');
  return lines.join('\n');
}

export type PermissionPresetLike = 'askEveryTime' | 'autoApprove' | 'fullAccess';

const PRESET_RANK: Record<PermissionPresetLike, number> = {
  askEveryTime: 0,
  autoApprove: 1,
  fullAccess: 2,
};

/** A side task may never run with a wider permission preset or file access than its parent. */
export function clampPresetToParent(
  requested: PermissionPresetLike,
  parentPreset: PermissionPresetLike | undefined | null,
  fallback: PermissionPresetLike = 'askEveryTime',
): PermissionPresetLike {
  const parent = parentPreset ?? fallback;
  return PRESET_RANK[requested] <= PRESET_RANK[parent] ? requested : parent;
}

export function clampFileAccessToParent(
  requested: 'workspace' | 'all' | undefined,
  parentAccess: 'workspace' | 'all' | undefined,
): 'workspace' | 'all' {
  return requested === 'all' && parentAccess === 'all' ? 'all' : 'workspace';
}

export interface SideTaskParentSeed {
  title?: string;
  cwd?: string;
  workspaceId?: string | null;
  modelId?: string;
  reasoningEffort?: ThinkingEffort;
  contextWindow?: number;
  permissionMode?: PermissionPresetLike;
  fileAccess?: 'workspace' | 'all';
  readOnlyRoots?: string[];
  systemPrompt?: string;
  allowedTools?: string[];
  agentLabel?: string;
}

/** Everything a side task inherits from its parent meta (same workspace, model, permissions, read-only roots). */
export function sideTaskInheritance(parent: SideTaskParentSeed, defaultPreset: PermissionPresetLike) {
  return {
    cwd: parent.cwd,
    workspaceId: parent.workspaceId ?? null,
    modelId: parent.modelId ?? '',
    reasoningEffort: parent.reasoningEffort ?? 'medium',
    contextWindow: parent.contextWindow,
    permissionMode: parent.permissionMode ?? defaultPreset,
    fileAccess: parent.fileAccess === 'all' ? ('all' as const) : ('workspace' as const),
    readOnlyRoots: parent.readOnlyRoots ? [...parent.readOnlyRoots] : undefined,
    agentLabel: parent.agentLabel,
    parentSystemPrompt: parent.systemPrompt,
  };
}
