import { create } from 'zustand';
import type { ThinkingEffort } from '../../shared/settings';
import { resolveDraftEffort } from '../../qoderBridge/effortMapping';
import type {
  MessageAttachment,
  StreamEvent,
  TranscriptMessage,
} from '../../shared/chat';
import { contextPercentFromUsage } from '../../shared/chat';
import { isCoveredByReplay, type ActiveRunReplay, type SeqStreamEvent } from '../../shared/runReplay';
import { contextWindowForModel } from '../../shared/models';
import type { SessionSummary } from '../../shared/session';
import type {
  ApprovalDecision,
  ApprovalRequest,
  AskUserRequest,
  AskUserResponse,
  BackgroundProcessInfo,
  TodoItem,
} from '../../shared/tools';
import {
  mergeAttachmentsWithLimits,
  reorderAttachmentsById,
  type IncomingAttachmentCandidate,
  type MergeAttachmentsResult,
} from '../../shared/dnd';
import { useAppStore } from './appStore';
import { useGoalStore } from './goalStore';
import { useBudgetStore } from './budgetStore';
import i18n from '../i18n';
import {
  computeSessionBudgetUsage,
  evaluateSessionBudget,
  hasActiveBudgetLimits,
} from '../../shared/sessionBudget';
import { GOAL_CONTINUE_PROMPT } from '../../shared/goal';
import {
  PLAN_APPROVED_PROMPT,
  buildPlanRevisionPrompt,
  nextPlanStatus,
  type PlanState,
} from '../../shared/planMode';
import { useSettingsStore } from './settingsStore';
import { loadFallbackConfig, selectNextFallbackModel } from '../../shared/modelFallback';
import { shortenTitle } from '../../shared/shortTitle';

interface FallbackTurnContext {
  prompt: string;
  attachments?: MessageAttachment[];
  triedModels: string[];
}

const activeTurnFallbackContext = new Map<string, FallbackTurnContext>();

export type PermissionMode = 'askEveryTime' | 'autoApprove' | 'fullAccess';

export interface WorkspaceItem {
  id: string;
  name: string;
  path: string;
  icon: string;
  color: string;
  indexed: boolean;
}

export interface TaskItem {
  id: string;
  title: string;
  workspaceId: string | null;
  cwd: string;
  updatedAt: string;
  createdAt?: string;
  pinned: boolean;
  unread: boolean;
  archived: boolean;
  isSideTask?: boolean;
  parentSessionId?: string | null;
  /** S22a-C: side task tab of the parent task (forks set isSideTask only). */
  sideTask?: boolean;
  sideClosed?: boolean;
  sideContext?: string;
  isBranch?: boolean;
  fileAccess?: 'workspace' | 'all';
  readOnlyRoots?: string[];
  agentLabel?: string;
  /** S24-K: the task's own permission preset. */
  permissionMode?: PermissionMode;
  /** S22a-A: managed git worktree the task runs in (cwd is the worktree folder). */
  worktreeId?: string;
  worktreeName?: string;
  worktreeBranch?: string;
  worktreeRepoPath?: string;
  systemPrompt?: string;
  allowedTools?: string[];
  modelId: string;
  effort: ThinkingEffort;
  availableEfforts?: ThinkingEffort[] | null;
  contextWindow: number;
  contextPercent: number;
  status: 'idle' | 'running' | 'waiting' | 'failed';
  messages: TranscriptMessage[];
  loaded?: boolean;
  queuedPrompts: Array<{ prompt: string; attachments?: MessageAttachment[] }>;
}

export type BackgroundProcessItem = BackgroundProcessInfo;

export interface AutomationItem {
  id: string;
  name: string;
  prompt: string;
  schedule: string;
  timezone: string;
  workspaceId: string | null;
  enabled: boolean;
  lastRunAt?: string;
}

interface SessionState {
  workspaces: WorkspaceItem[];
  activeWorkspaceId: string | null;
  tasks: TaskItem[];
  activeTaskId: string | null;
  hydrated: boolean;
  dailyCounts: Record<string, number>;
  permissionMode: PermissionMode;
  planMode: boolean;
  planByTask: Record<string, PlanState>;
  approvePlan: (taskId: string) => Promise<void>;
  rejectPlan: (taskId: string, feedback: string) => void;
  revisePlan: (taskId: string) => Promise<void>;
  dismissPlan: (taskId: string) => void;
  selectedModelId: string;
  selectedEffort: ThinkingEffort;
  activeAvailableEfforts: ThinkingEffort[] | null | undefined;
  backgroundProcesses: BackgroundProcessItem[];
  pendingApprovals: Record<string, ApprovalRequest>;
  pendingAskUser: AskUserRequest | null;
  todosByTask: Record<string, TodoItem[]>;
  quickNotesText: string;
  automations: AutomationItem[];
  pendingComposerAttachments: MessageAttachment[];
  /** Text to put into the next mounted composer (not sent); consumed once. */
  composerPrefill: { text: string; nonce: number } | null;
  setComposerPrefill: (text: string | null) => void;
  /** A search result to scroll to and flash once the task transcript is loaded. */
  searchFocus: { taskId: string; text: string; nonce: number } | null;
  setSearchFocus: (focus: { taskId: string; text: string } | null) => void;

  initFromMain: (preferredSessionId?: string | null) => Promise<void>;
  enqueueComposerAttachment: (att: MessageAttachment) => void;
  addComposerAttachments: (incoming: IncomingAttachmentCandidate[]) => MergeAttachmentsResult;
  removeComposerAttachment: (id: string) => void;
  reorderComposerAttachments: (sourceId: string, targetId: string) => void;
  clearComposerAttachments: () => void;
  refreshDailyCounts: () => Promise<void>;
  addWorkspace: (ws: Omit<WorkspaceItem, 'id'>) => Promise<WorkspaceItem>;
  setActiveWorkspaceId: (id: string | null) => void;
  /** S25-J: rename / recolor a workspace (the folder and its tasks stay). */
  updateWorkspace: (id: string, patch: Partial<Pick<WorkspaceItem, 'name' | 'color' | 'icon'>>) => Promise<void>;
  /** S25-J: take a workspace off the list; its folder and tasks are not touched. */
  removeWorkspace: (id: string) => Promise<void>;
  setActiveTaskId: (id: string | null) => void;
  loadTask: (taskId: string) => Promise<void>;
  forkTask: (taskId: string) => Promise<string | null>;
  /** S18-D: new task with this task's history up to message `index` (inclusive). */
  branchTask: (taskId: string, index: number) => Promise<string>;
  createTask: (
    prompt: string,
    opts?: {
      workspaceId?: string | null;
      cwd?: string;
      isSideTask?: boolean;
      skipSend?: boolean;
      attachments?: MessageAttachment[];
      modelId?: string;
      effort?: ThinkingEffort;
      systemPrompt?: string;
      allowedTools?: string[];
      clearedFrom?: string;
      /** S18-I: chip text; its name (after "Agent: "/"Team: ") prefixes the title. */
      agentLabel?: string;
      /** S22a-A: create the task inside a new managed git worktree of the selected workspace. */
      worktree?: { name?: string };
    },
  ) => Promise<TaskItem>;
  sendMessageToTask: (
    taskId: string,
    prompt: string,
    attachments?: MessageAttachment[],
    opts?: { approvedPlan?: string; goalAuto?: boolean; modelId?: string; skipResetFallback?: boolean },
  ) => Promise<void>;
  stopTask: (taskId: string) => void;
  compactTask: (taskId: string) => Promise<void>;
  /** `/clear`: a new Goose session with the same workspace, model and effort; the old one stays in history. */
  clearTask: (taskId: string) => Promise<TaskItem>;
  exportTask: (taskId: string, format?: 'json' | 'markdown') => Promise<{ saved: boolean; path: string | null }>;
  applyStreamEvent: (ev: StreamEvent) => void;
  /** S25: after a renderer reload, rebuilds turns still running in the bridge from their recorded events. */
  resyncActiveRuns: () => Promise<void>;
  /** S25: adds tasks the app created itself (automation runs) without resetting the list. */
  syncTaskList: () => Promise<void>;
  /** S22a-C: adds a side task session (tab of the current main task) without changing the active task. */
  addSideTask: (summary: SessionSummary) => TaskItem;
  markSideTaskClosed: (sessionId: string, closed: boolean) => void;
  /** Removes a task from the renderer list only (the bridge already deleted it). */
  removeTaskLocal: (taskId: string) => void;
  /** S25: drops the prompts waiting for the running turn. */
  clearQueue: (taskId: string) => void;
  removeQueued: (taskId: string, index: number) => void;
  seedMessagesForTest: (taskId: string, messages: TranscriptMessage[]) => void;
  localArtifactsBySession: Record<string, TranscriptMessage[]>;
  appendLocalArtifactCard: (
    sessionId: string | null | undefined,
    artifact: Extract<import('../../shared/chat').ContentBlock, { type: 'artifact' }>,
  ) => void;
  renameTask: (taskId: string, title: string) => void;
  /** S18-E: switch the task between "Workspace only" and "All files". */
  setTaskFileAccess: (taskId: string, mode: 'workspace' | 'all', acknowledge?: boolean) => Promise<void>;
  togglePinTask: (taskId: string) => void;
  toggleUnreadTask: (taskId: string, unread?: boolean) => void;
  archiveTask: (taskId: string) => void;
  /** S22a-A: the bridge archived this task itself (deleting its worktree); only the local list changes. */
  markTaskArchived: (taskId: string) => void;
  unarchiveTask: (taskId: string) => void;
  deleteTask: (taskId: string) => void;
  /** S24-J: remove from the list only (the delete itself waits for the Undo window). */
  hideTask: (taskId: string) => { task: TaskItem; index: number } | null;
  restoreTask: (task: TaskItem, index: number) => void;
  clearArchivedTasks: () => void;
  setPermissionMode: (mode: PermissionMode) => void;
  togglePlanMode: () => void;
  setSelectedModel: (modelId: string) => void;
  setSelectedEffort: (effort: ThinkingEffort) => void;
  setPendingApproval: (req: ApprovalRequest) => void;
  respondApproval: (sessionId: string, approvalId: string, decision: ApprovalDecision) => Promise<void>;
  setPendingAskUser: (req: AskUserRequest | null) => void;
  respondAskUser: (response: AskUserResponse) => Promise<void>;
  setProcessesSnapshot: (processes: BackgroundProcessInfo[]) => void;
  setSessionTodos: (sessionId: string, todos: TodoItem[]) => void;
  killBackgroundProcess: (id: string) => void;
  setQuickNotesText: (text: string) => void;
  addAutomation: (item: Omit<AutomationItem, 'id'>) => void;
  toggleAutomation: (id: string) => void;
  deleteAutomation: (id: string) => void;
  taskDisabledSkills: Record<string, string[]>;
  toggleTaskSkill: (taskId: string, slug: string) => void;
}

export const TURN_RUNNING_ERROR = 'Stop the current turn first';

export function isTaskBusy(task: Pick<TaskItem, 'status'>): boolean {
  return task.status === 'running' || task.status === 'waiting';
}

function summaryToTaskItem(s: SessionSummary): TaskItem {
  return {
    id: s.sessionId,
    title: s.title,
    workspaceId: s.workspaceId,
    cwd: s.cwd,
    updatedAt: s.updatedAt,
    createdAt: s.createdAt,
    pinned: s.pinned,
    unread: s.unread,
    archived: s.archived,
    isSideTask: s.isSideTask,
    parentSessionId: s.parentSessionId ?? null,
    sideTask: s.sideTask,
    sideClosed: s.sideClosed,
    sideContext: s.sideContext,
    isBranch: s.isBranch,
    fileAccess: s.fileAccess ?? 'workspace',
    permissionMode: s.permissionMode,
    readOnlyRoots: s.readOnlyRoots,
    agentLabel: s.agentLabel,
    worktreeId: s.worktreeId,
    worktreeName: s.worktreeName,
    worktreeBranch: s.worktreeBranch,
    worktreeRepoPath: s.worktreeRepoPath,
    systemPrompt: s.systemPrompt,
    allowedTools: s.allowedTools,
    modelId: s.modelId,
    effort: s.reasoningEffort,
    availableEfforts: s.availableEfforts,
    contextWindow: s.contextWindow,
    contextPercent: s.contextPercent,
    status: 'idle',
    messages: [],
    loaded: false,
    queuedPrompts: [],
  };
}

const RELOAD_TRANSCRIPTS_KEY = 'skein.reloadTranscripts';

/** S25: transcripts of running tasks survive a renderer reload in sessionStorage (one window, one reload). */
function readReloadTranscript(taskId: string): TranscriptMessage[] | null {
  try {
    const all = JSON.parse(window.sessionStorage.getItem(RELOAD_TRANSCRIPTS_KEY) ?? '{}') as Record<string, TranscriptMessage[]>;
    return Array.isArray(all[taskId]) ? all[taskId] : null;
  } catch {
    return null;
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeunload', () => {
    try {
      const running = useSessionStore.getState().tasks.filter((t) => t.status === 'running' && t.loaded);
      const keep: Record<string, TranscriptMessage[]> = {};
      for (const t of running) keep[t.id] = t.messages;
      if (running.length > 0) window.sessionStorage.setItem(RELOAD_TRANSCRIPTS_KEY, JSON.stringify(keep));
      else window.sessionStorage.removeItem(RELOAD_TRANSCRIPTS_KEY);
    } catch {
      // storage full or unavailable: the resync still restores the running turn itself
    }
  });
}

/** S25: live events with a replay seq wait here while a resync is running. */
let resyncBuffer: SeqStreamEvent[] | null = null;
/** S25: runId → last replay seq already shown, for events that arrive after the resync. */
const resyncedRuns = new Map<string, number>();

/**
 * S25: the running turn as the bridge recorded it. Goose's session/load replay may hold a partial copy
 * of the same turn after the last user message; it is replaced by the recorded events.
 */
export function rebuildRunningTurn(messages: TranscriptMessage[], run: ActiveRunReplay): TranscriptMessage[] {
  let lastUser = messages.length - 1;
  while (lastUser >= 0 && messages[lastUser].role !== 'user') lastUser--;
  let next = messages.slice(0, lastUser + 1).filter((m) => m.id !== run.messageId);
  for (const ev of run.events) next = reduceStreamEventOnMessages(next, ev);
  return next;
}

export function reduceStreamEventOnMessages(
  messages: TranscriptMessage[],
  ev: StreamEvent,
  context?: { modelId?: string },
): TranscriptMessage[] {
  if (ev.type === 'session_title' || ev.type === 'config_options' || ev.type === 'plan_ready' || ev.type === 'approval_resolved' || ev.type === 'goal_loop') return messages;
  const next = [...messages];
  // The streaming message is the last one: search from the end.
  let idx = next.length - 1;
  while (idx >= 0 && next[idx].id !== ev.messageId) idx--;

  const initialMetrics = () => ({
    startedAt: Date.now(),
    retryCount: 0,
    ...(context?.modelId ? { modelId: context.modelId } : {}),
  });

  if (ev.type === 'run_start') {
    if (idx === -1) {
      next.push({
        id: ev.messageId,
        role: 'assistant',
        timestamp: new Date().toISOString(),
        status: 'streaming',
        blocks: [],
        metrics: initialMetrics(),
      });
    }
    return next;
  }

  if (idx === -1) {
    // A renderer reload drops the run_start of a turn that is still running (for example one waiting on an
    // approval): the first content event of that turn opens its message so the rest of the reply is shown.
    const opensMessage = ev.type === 'thinking_start' || ev.type === 'tool_start' || ev.type === 'text_delta' || ev.type === 'notice';
    if (!opensMessage) return messages;
    next.push({
      id: ev.messageId,
      role: 'assistant',
      timestamp: new Date().toISOString(),
      status: 'streaming',
      blocks: [],
      metrics: initialMetrics(),
    });
    idx = next.length - 1;
  }
  const msg: TranscriptMessage = {
    ...next[idx],
    blocks: [...next[idx].blocks],
  };
  const prevMetrics = next[idx].metrics;
  if (prevMetrics) {
    msg.metrics = { ...prevMetrics };
  }
  const markFirstToken = () => {
    if (msg.metrics && msg.metrics.firstTokenAt === undefined) {
      msg.metrics.firstTokenAt = Date.now();
    }
  };

  switch (ev.type) {
    case 'thinking_start': {
      const thIdx = msg.blocks.findIndex((b) => b.type === 'thinking');
      if (thIdx === -1) {
        msg.blocks.push({ type: 'thinking', phrase: ev.phrase, text: '', active: true });
      } else {
        const prev = msg.blocks[thIdx] as Extract<TranscriptMessage['blocks'][number], { type: 'thinking' }>;
        msg.blocks[thIdx] = { ...prev, phrase: ev.phrase, active: true };
      }
      break;
    }
    case 'thinking_delta': {
      markFirstToken();
      const thIdx = msg.blocks.findIndex((b) => b.type === 'thinking');
      if (thIdx !== -1) {
        const prev = msg.blocks[thIdx] as Extract<TranscriptMessage['blocks'][number], { type: 'thinking' }>;
        msg.blocks[thIdx] = { ...prev, text: prev.text + ev.delta };
      }
      break;
    }
    case 'tool_start': {
      markFirstToken();
      msg.blocks = msg.blocks.map((b) => (b.type === 'thinking' ? { ...b, active: false } : b));
      const tgIdx = msg.blocks.findIndex((b) => b.type === 'tool_group' && b.id === ev.groupId);
      if (tgIdx === -1) {
        msg.blocks.push({
          type: 'tool_group',
          id: ev.groupId,
          status: 'running',
          startedAt: Date.now(),
          tools: [ev.tool],
        });
      } else {
        const prev = msg.blocks[tgIdx] as Extract<TranscriptMessage['blocks'][number], { type: 'tool_group' }>;
        msg.blocks[tgIdx] = { ...prev, status: 'running', tools: [...prev.tools, ev.tool] };
      }
      break;
    }
    case 'tool_progress': {
      const tgIdx = msg.blocks.findIndex((b) => b.type === 'tool_group' && b.id === ev.groupId);
      if (tgIdx === -1) break;
      const prev = msg.blocks[tgIdx] as Extract<TranscriptMessage['blocks'][number], { type: 'tool_group' }>;
      msg.blocks[tgIdx] = {
        ...prev,
        tools: prev.tools.map((tool) => (tool.id === ev.toolId && tool.status === 'running' ? { ...tool, output: ev.output } : tool)),
      };
      break;
    }
    case 'tool_end': {
      const tgIdx = msg.blocks.findIndex((b) => b.type === 'tool_group' && b.id === ev.groupId);
      if (tgIdx !== -1) {
        const prev = msg.blocks[tgIdx] as Extract<TranscriptMessage['blocks'][number], { type: 'tool_group' }>;
        const updatedTools = prev.tools.map((tool) =>
          tool.id === ev.toolId
            ? {
                ...tool,
                status: ev.status,
                output: ev.output,
                error: ev.error,
                durationMs: ev.durationMs,
                diff: ev.diff,
                images: ev.images,
                ...(ev.artifactPath ? { artifactPath: ev.artifactPath } : {}),
                ...(ev.subagentSessionId
                  ? { subagent: { ...tool.subagent, subagentSessionId: ev.subagentSessionId } }
                  : {}),
              }
            : tool,
        );
        msg.blocks[tgIdx] = {
          ...prev,
          status: updatedTools.every((t) => t.status !== 'running') ? 'done' : 'running',
          tools: updatedTools,
        };
      }
      break;
    }
    case 'text_delta': {
      markFirstToken();
      msg.blocks = msg.blocks.map((b) => (b.type === 'thinking' ? { ...b, active: false } : b));
      const last = msg.blocks[msg.blocks.length - 1];
      if (last && last.type === 'text') {
        msg.blocks[msg.blocks.length - 1] = { type: 'text', text: last.text + ev.delta };
      } else {
        msg.blocks.push({ type: 'text', text: ev.delta });
      }
      break;
    }
    case 'usage':
      msg.usage = {
        inputTokens: ev.usage.inputTokens || msg.usage?.inputTokens || 0,
        outputTokens: ev.usage.outputTokens || msg.usage?.outputTokens || 0,
        ...(ev.usage.costUsd !== undefined
          ? { costUsd: ev.usage.costUsd }
          : msg.usage?.costUsd !== undefined
            ? { costUsd: msg.usage.costUsd }
            : {}),
      };
      break;
    case 'notice': {
      if (ev.kind === 'retry') {
        msg.metrics = {
          ...(msg.metrics ?? initialMetrics()),
          retryCount: (msg.metrics?.retryCount ?? 0) + 1,
        };
      }
      const retryIdx =
        ev.kind === 'retry'
          ? msg.blocks.findIndex((b) => b.type === 'notice' && b.kind === 'retry')
          : -1;
      if (retryIdx !== -1) msg.blocks[retryIdx] = { type: 'notice', kind: ev.kind, text: ev.text };
      else msg.blocks.push({ type: 'notice', kind: ev.kind, text: ev.text });
      break;
    }
    case 'done':
      msg.blocks = msg.blocks.map((b) =>
        b.type === 'thinking'
          ? { ...b, active: false }
          : b.type === 'tool_group'
            ? { ...b, status: 'done' }
            : b,
      );
      msg.status = 'done';
      if (ev.usage) {
        msg.usage = {
          inputTokens: ev.usage.inputTokens || msg.usage?.inputTokens || 0,
          outputTokens: ev.usage.outputTokens || msg.usage?.outputTokens || 0,
          ...(ev.usage.costUsd !== undefined
            ? { costUsd: ev.usage.costUsd }
            : msg.usage?.costUsd !== undefined
              ? { costUsd: msg.usage.costUsd }
              : {}),
        };
      }
      if (msg.metrics) msg.metrics.finishedAt = Date.now();
      break;
    case 'aborted':
      msg.blocks = msg.blocks.map((b) =>
        b.type === 'thinking'
          ? { ...b, active: false }
          : b.type === 'tool_group'
            ? {
                ...b,
                status: 'done',
                tools: b.tools.map((t) => (t.status === 'running' ? { ...t, status: 'aborted' } : t)),
              }
            : b,
      );
      msg.status = 'aborted';
      if (msg.metrics) msg.metrics.finishedAt = Date.now();
      break;
    case 'error':
      msg.blocks = msg.blocks.map((b) => (b.type === 'thinking' ? { ...b, active: false } : b));
      msg.status = 'error';
      msg.errorMessage = ev.error;
      if (msg.metrics) msg.metrics.finishedAt = Date.now();
      break;
  }

  next[idx] = msg;
  return next;
}

function loadInitialQuickNotes(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('skein.quickNotes');
      if (saved !== null) return saved;
    }
  } catch {
    // Ignore storage errors in non-browser tests
  }
  return '';
}

let mainWindowFocused = true;
/** Real OS focus of the main window, pushed from the main process (document.hasFocus() is unreliable in Electron). */
export function setMainWindowFocused(focused: boolean): void {
  mainWindowFocused = focused;
}

export function messagesAddedSince(before: TranscriptMessage[], now: TranscriptMessage[]): TranscriptMessage[] {
  if (now === before || now.length <= before.length) return [];
  const known = new Set(before.map((m) => m.id));
  return now.slice(before.length).filter((m) => !known.has(m.id));
}

export const useSessionStore = create<SessionState>((set, get) => ({
  workspaces: [],
  activeWorkspaceId: null,
  tasks: [],
  activeTaskId: null,
  hydrated: false,
  dailyCounts: {},
  permissionMode: 'askEveryTime',
  composerPrefill: null,
  setComposerPrefill: (text) => set({ composerPrefill: text === null ? null : { text, nonce: Date.now() } }),
  searchFocus: null,
  setSearchFocus: (focus) => set({ searchFocus: focus ? { ...focus, nonce: Date.now() } : null }),
  planMode: false,
  planByTask: {},
  approvePlan: async (taskId) => {
    const plan = get().planByTask[taskId];
    if (!plan || (plan.status !== 'ready' && plan.status !== 'rejected')) return;
    const task = get().tasks.find((t) => t.id === taskId);
    if (!task || isTaskBusy(task)) return;
    set((s) => ({
      planMode: false,
      planByTask: { ...s.planByTask, [taskId]: { ...plan, status: 'approved', updatedAt: new Date().toISOString() } },
    }));
    await get().sendMessageToTask(taskId, PLAN_APPROVED_PROMPT, undefined, { approvedPlan: plan.text });
  },
  rejectPlan: (taskId, feedback) =>
    set((s) => {
      const plan = s.planByTask[taskId];
      const status = nextPlanStatus(plan?.status, 'reject');
      if (!plan || !status) return s;
      return {
        planMode: true,
        planByTask: { ...s.planByTask, [taskId]: { ...plan, status, feedback: feedback.trim() || undefined, updatedAt: new Date().toISOString() } },
      };
    }),
  revisePlan: async (taskId) => {
    const plan = get().planByTask[taskId];
    const task = get().tasks.find((t) => t.id === taskId);
    if (!plan || !task || isTaskBusy(task)) return;
    set({ planMode: true });
    await get().sendMessageToTask(taskId, buildPlanRevisionPrompt(plan.feedback ?? ''));
  },
  dismissPlan: (taskId) =>
    set((s) => {
      const next = { ...s.planByTask };
      delete next[taskId];
      return { planByTask: next };
    }),
  selectedModelId: '',
  selectedEffort: 'medium',
  activeAvailableEfforts: undefined,
  backgroundProcesses: [],
  pendingApprovals: {},
  pendingAskUser: null,
  todosByTask: {},
  localArtifactsBySession: {},
  quickNotesText: loadInitialQuickNotes(),
  automations: [],
  pendingComposerAttachments: [],

  enqueueComposerAttachment: (att) =>
    set((s) => {
      if (s.pendingComposerAttachments.some((x) => x.id === att.id)) {
        return s;
      }
      const merged = mergeAttachmentsWithLimits(s.pendingComposerAttachments, [att]);
      return merged.added.length > 0 ? { pendingComposerAttachments: merged.next } : s;
    }),

  addComposerAttachments: (incoming) => {
    const merged = mergeAttachmentsWithLimits(get().pendingComposerAttachments, incoming);
    if (merged.added.length > 0) {
      set({ pendingComposerAttachments: merged.next });
    }
    return merged;
  },

  removeComposerAttachment: (id) =>
    set((s) => {
      const target = s.pendingComposerAttachments.find((x) => x.id === id);
      if (
        target?.previewUrl?.startsWith('blob:') &&
        typeof URL !== 'undefined' &&
        typeof URL.revokeObjectURL === 'function'
      ) {
        try {
          URL.revokeObjectURL(target.previewUrl);
        } catch {
          // Ignore revoke failures
        }
      }
      return {
        pendingComposerAttachments: s.pendingComposerAttachments.filter((x) => x.id !== id),
      };
    }),

  reorderComposerAttachments: (sourceId, targetId) =>
    set((s) => ({
      pendingComposerAttachments: reorderAttachmentsById(
        s.pendingComposerAttachments,
        sourceId,
        targetId,
      ),
    })),

  clearComposerAttachments: () => set({ pendingComposerAttachments: [] }),

  initFromMain: async (preferredSessionId) => {
    if (typeof window === 'undefined' || !window.qoder?.sessions) {
      set({ hydrated: true });
      return;
    }

    const [wsList, sessList, counts, procList] = await Promise.all([
      window.qoder.workspace.list(),
      window.qoder.sessions.list(),
      window.qoder.sessions.dailyCounts(),
      window.qoder.processes?.list ? window.qoder.processes.list() : Promise.resolve([]),
    ]);

    const mappedTasks = sessList.map(summaryToTaskItem);
    const targetId =
      (preferredSessionId && mappedTasks.some((t) => t.id === preferredSessionId) ? preferredSessionId : null) ??
      mappedTasks.find((t) => !t.archived && !t.sideTask)?.id ??
      null;

    if (!useSettingsStore.getState().loaded && typeof window !== 'undefined' && window.qoder?.settings) {
      const fresh = await window.qoder.settings.get().catch(() => null);
      if (fresh) useSettingsStore.setState({ settings: fresh, loaded: true });
    }
    const modelCfg = useSettingsStore.getState().settings.model;

    set({
      workspaces: wsList,
      activeWorkspaceId: wsList[0]?.id ?? null,
      tasks: mappedTasks,
      activeTaskId: targetId,
      selectedModelId: modelCfg.defaultModelId || '',
      selectedEffort: resolveDraftEffort(modelCfg, modelCfg.defaultModelId || undefined),
      activeAvailableEfforts: undefined,
      dailyCounts: counts,
      backgroundProcesses: procList,
      hydrated: true,
    });

    if (targetId) {
      await get().loadTask(targetId);
    }
    await get().resyncActiveRuns();
  },

  syncTaskList: async () => {
    if (typeof window === 'undefined' || !window.qoder?.sessions) return;
    const list = (await window.qoder.sessions.list()).map(summaryToTaskItem);
    const known = new Set(get().tasks.map((t) => t.id));
    const fresh = list.filter((t) => !known.has(t.id));
    if (fresh.length > 0) set((s) => ({ tasks: [...fresh, ...s.tasks.filter((t) => !fresh.some((f) => f.id === t.id))] }));
    // S22a-C: side task flags (closed/recoverable) can change in another window or in Task monitor.
    set((s) => ({
      tasks: s.tasks.map((t) => {
        const remote = list.find((x) => x.id === t.id);
        if (!remote || !t.sideTask) return t;
        if (Boolean(remote.sideClosed) === Boolean(t.sideClosed)) return t;
        return { ...t, sideClosed: remote.sideClosed };
      }),
    }));
    await get().resyncActiveRuns();
  },

  addSideTask: (summary) => {
    const side: TaskItem = { ...summaryToTaskItem(summary), loaded: true, status: 'idle', queuedPrompts: [] };
    set((s) => ({
      tasks: [side, ...s.tasks.filter((t) => t.id !== side.id)],
    }));
    return side;
  },

  markSideTaskClosed: (sessionId, closed) => {
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === sessionId ? { ...t, sideClosed: closed } : t)),
    }));
  },

  removeTaskLocal: (taskId) => {
    set((s) => ({
      tasks: s.tasks.filter((t) => t.id !== taskId),
    }));
  },

  resyncActiveRuns: async () => {
    if (typeof window === 'undefined' || !window.qoder?.chat?.activeRuns) return;
    resyncBuffer = [];
    let runs: ActiveRunReplay[] = [];
    try {
      runs = await window.qoder.chat.activeRuns();
      for (const run of runs) {
        const task = get().tasks.find((t) => t.id === run.sessionId);
        if ((!task || !task.loaded) && task?.status !== 'running') await get().loadTask(run.sessionId).catch(() => undefined);
        set((s) => ({
          tasks: s.tasks.map((t) =>
            t.id === run.sessionId ? { ...t, status: 'running', messages: rebuildRunningTurn(t.messages, run) } : t,
          ),
        }));
      }
    } finally {
      for (const run of runs) resyncedRuns.set(run.runId, run.lastSeq);
      const buffered = resyncBuffer ?? [];
      resyncBuffer = null;
      for (const ev of buffered) if (!isCoveredByReplay(ev, runs)) get().applyStreamEvent(ev);
    }
  },

  refreshDailyCounts: async () => {
    if (typeof window === 'undefined' || !window.qoder?.sessions) return;
    const counts = await window.qoder.sessions.dailyCounts();
    set({ dailyCounts: counts });
  },

  addWorkspace: async (ws) => {
    if (typeof window !== 'undefined' && window.qoder?.workspace?.add) {
      const saved = await window.qoder.workspace.add(ws);
      set((s) => ({
        workspaces: s.workspaces.some((x) => x.id === saved.id)
          ? s.workspaces
          : [...s.workspaces, saved],
        activeWorkspaceId: saved.id,
      }));
      return saved;
    }
    const item: WorkspaceItem = { ...ws, id: `ws-${Date.now()}` };
    set((s) => ({ workspaces: [...s.workspaces, item], activeWorkspaceId: item.id }));
    return item;
  },

  setActiveWorkspaceId: (id) => set({ activeWorkspaceId: id }),

  updateWorkspace: async (id, patch) => {
    const saved = await window.qoder.workspace.update(id, patch);
    set((s) => ({ workspaces: s.workspaces.map((w) => (w.id === id ? { ...w, ...saved } : w)) }));
  },

  removeWorkspace: async (id) => {
    await window.qoder.workspace.remove(id);
    set((s) => ({
      workspaces: s.workspaces.filter((w) => w.id !== id),
      activeWorkspaceId: s.activeWorkspaceId === id ? null : s.activeWorkspaceId,
    }));
  },

  setActiveTaskId: (id) => {
    set({
      activeTaskId: id,
      ...(id
        ? {}
        : {
            activeAvailableEfforts: undefined,
            selectedEffort: resolveDraftEffort(useSettingsStore.getState().settings.model, get().selectedModelId || undefined),
          }),
    });
    if (id && get().tasks.find((t) => t.id === id)?.unread) get().toggleUnreadTask(id, false);
    if (id) {
      // The engine can be restarting (e.g. right after removing models); a failed reload is non-fatal.
      void get().loadTask(id).catch(() => undefined);
    }
  },

  loadTask: async (taskId) => {
    const current = get().tasks.find((t) => t.id === taskId);
    if (current?.status === 'running') {
      if (get().activeTaskId === taskId) {
        set({
          selectedModelId: current.modelId,
          selectedEffort: current.effort,
          activeAvailableEfforts: current.availableEfforts,
        });
      }
      return;
    }
    if (typeof window === 'undefined' || !window.qoder?.sessions) return;
    const messagesAtLoad = current?.messages ?? [];
    let detail: Awaited<ReturnType<typeof window.qoder.sessions.load>>;
    try {
      detail = await window.qoder.sessions.load(taskId);
    } catch (err) {
      // The task was deleted while its load was in flight: nothing left to show.
      if (!get().tasks.some((t) => t.id === taskId)) return;
      throw err;
    }
    if (!detail) return;
    if (detail.liveTurn) {
      // S25: the bridge skips session/load during a live turn; the transcript kept across the reload wins.
      const kept = readReloadTranscript(taskId);
      if (kept && kept.length >= detail.messages.length) detail = { ...detail, messages: kept };
    }
    const isStillActive = get().activeTaskId === taskId;
    // S25: a task the app created itself (automation run) may be opened before the list has it.
    // Only re-add when the task was absent before the load: if it existed and was deleted while the load was in flight, it must stay gone.
    if (!current && !get().tasks.some((t) => t.id === taskId)) {
      set((s) => ({ tasks: [{ ...summaryToTaskItem(detail), messages: [], loaded: false, status: 'idle', queuedPrompts: [] }, ...s.tasks] }));
    }
    set((s) => ({
      ...(isStillActive
        ? {
            selectedModelId: detail.modelId,
            selectedEffort: detail.reasoningEffort,
            activeAvailableEfforts: detail.availableEfforts,
          }
        : {}),
      tasks: s.tasks.map((t) =>
        t.id === taskId
          ? {
              ...summaryToTaskItem(detail),
              // A turn sent while the replay was in flight keeps its messages,
              // otherwise its stream events would target messages that no longer exist.
              messages: [
                ...(detail.messages.length > 0 || !t.loaded ? detail.messages : messagesAtLoad),
                ...messagesAddedSince(messagesAtLoad, t.messages),
                ...(s.localArtifactsBySession[taskId] ?? []).filter(
                  (lm) =>
                    !(detail.messages.some((dm) => dm.id === lm.id) || t.messages.some((tm) => tm.id === lm.id)),
                ),
              ],
              loaded: true,
              status: t.status === 'running' ? 'running' : 'idle',
              queuedPrompts: t.queuedPrompts,
            }
          : t,
      ),
    }));
  },

  forkTask: async (taskId) => {
    if (typeof window === 'undefined' || !window.qoder?.sessions?.fork) return null;
    const detail = await window.qoder.sessions.fork(taskId);
    if (!detail) return null;
    const forkedTask: TaskItem = {
      ...summaryToTaskItem(detail),
      messages: detail.messages,
      loaded: true,
      status: 'idle',
      queuedPrompts: [],
    };
    set((s) => ({
      tasks: [forkedTask, ...s.tasks.filter((t) => t.id !== forkedTask.id)],
      activeTaskId: forkedTask.id,
      selectedModelId: detail.modelId,
      selectedEffort: detail.reasoningEffort,
      activeAvailableEfforts: detail.availableEfforts,
    }));
    void get().refreshDailyCounts();
    return forkedTask.id;
  },

  branchTask: async (taskId, index) => {
    const task = get().tasks.find((t) => t.id === taskId);
    if (!task) throw new Error(`Unknown task ${taskId}`);
    if (isTaskBusy(task)) throw new Error(TURN_RUNNING_ERROR);
    const detail = await window.qoder.sessions.branch(
      taskId,
      index,
      task.messages.map((m) => m.role),
    );
    const branch: TaskItem = { ...summaryToTaskItem(detail), messages: detail.messages, loaded: true, status: 'idle', queuedPrompts: [] };
    set((s) => ({
      tasks: [branch, ...s.tasks.filter((t) => t.id !== branch.id)],
      activeTaskId: branch.id,
      selectedModelId: detail.modelId,
      selectedEffort: detail.reasoningEffort,
      activeAvailableEfforts: detail.availableEfforts,
    }));
    void get().refreshDailyCounts();
    return branch.id;
  },

  createTask: async (prompt, opts) => {
    const state = get();
    const wsId = opts?.workspaceId !== undefined ? opts.workspaceId : state.activeWorkspaceId;
    const ws = state.workspaces.find((w) => w.id === wsId) ?? null;
    const effectiveCwd = opts?.cwd !== undefined ? opts.cwd : (ws?.path ?? '');
    const effectiveModelId = opts?.modelId || state.selectedModelId;
    const effectiveEffort = opts?.effort || state.selectedEffort;
    const hasAttachments = Boolean(opts?.attachments && opts.attachments.length > 0);
    const fallbackTitle = hasAttachments ? opts!.attachments![0].name : 'New task';
    const firstLine = (prompt.trim().split(/\r?\n/)[0] ?? '').trim() || fallbackTitle;
    const agentName = opts?.agentLabel?.replace(/^(Agent|Team):\s*/, '');
    const title = agentName ? shortenTitle(`${agentName}: ${firstLine}`, 72) : shortenTitle(firstLine);

    let task: TaskItem;
    if (typeof window !== 'undefined' && window.qoder?.sessions) {
      const summary = await window.qoder.sessions.create({
        title: opts?.isSideTask ? `Side: ${title}` : title,
        workspaceId: ws?.id ?? null,
        cwd: effectiveCwd,
        modelId: effectiveModelId,
        reasoningEffort: effectiveEffort,
        contextWindow: contextWindowForModel(effectiveModelId, useSettingsStore.getState().settings.model.customModels),
        isSideTask: opts?.isSideTask,
        systemPrompt: opts?.systemPrompt,
        allowedTools: opts?.allowedTools,
        ...(opts?.clearedFrom ? { clearedFrom: opts.clearedFrom } : {}),
        ...(opts?.agentLabel ? { agentLabel: opts.agentLabel } : {}),
        ...(opts?.worktree ? { worktree: { enabled: true, name: opts.worktree.name } } : {}),
      });
      task = { ...summaryToTaskItem(summary), loaded: true };
    } else {
      task = {
        id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: opts?.isSideTask ? `Side: ${title}` : title,
        workspaceId: ws?.id ?? null,
        cwd: effectiveCwd,
        updatedAt: new Date().toISOString(),
        pinned: false,
        unread: false,
        archived: false,
        isSideTask: opts?.isSideTask,
        systemPrompt: opts?.systemPrompt,
        allowedTools: opts?.allowedTools,
        modelId: effectiveModelId,
        effort: effectiveEffort,
        contextWindow: contextWindowForModel(effectiveModelId, useSettingsStore.getState().settings.model.customModels),
        contextPercent: 0,
        status: 'idle',
        messages: [],
        loaded: true,
        queuedPrompts: [],
      };
    }

    set((s) => ({
      tasks: [task, ...s.tasks],
      activeTaskId: task.id,
      selectedModelId: effectiveModelId,
      selectedEffort: effectiveEffort,
      activeAvailableEfforts: task.availableEfforts,
    }));

    void get().refreshDailyCounts();

    if ((prompt.trim() || hasAttachments) && !opts?.skipSend) {
      await get().sendMessageToTask(task.id, prompt, opts?.attachments);
    }
    return task;
  },

  sendMessageToTask: async (taskId, prompt, attachments, opts) => {
    const trimmed = prompt.trim();
    if (!trimmed && (!attachments || attachments.length === 0)) return;
    const state = get();
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;

    const goal = useGoalStore.getState().goals[taskId];
    if (goal?.status === 'limit_reached' && trimmed !== '/compact') {
      useAppStore.getState().pushToast('Goal limit reached — clear the goal or raise its limit to continue', 'error');
      useGoalStore.getState().openEditor(taskId);
      return;
    }

    const budget = useBudgetStore.getState().budgetsByTask[taskId];
    if (budget && hasActiveBudgetLimits(budget) && trimmed !== '/compact') {
      const budgetStatus = evaluateSessionBudget(
        budget,
        computeSessionBudgetUsage(task.messages, budget.startedAt),
      );
      if (budget.mode === 'hard' && budgetStatus.level === 'exceeded') {
        useBudgetStore.getState().markNotified(taskId, 'exceeded');
        useAppStore.getState().pushToast(i18n.t('s26.budget.hardBlockedToast'), 'error');
        return;
      }
    }

    const inputPolicy = useSettingsStore.getState().settings.taskRuntime.inputWhileRunning;
    if (task.status === 'running') {
      if (inputPolicy === 'block') {
        useAppStore
          .getState()
          .pushToast('Waiting for current turn to finish (Input while running: Block)', 'info');
        return;
      }
      if (inputPolicy === 'queue') {
        set((s) => ({
          tasks: s.tasks.map((t) =>
            t.id === taskId
              ? { ...t, queuedPrompts: [...t.queuedPrompts, { prompt: trimmed, attachments }] }
              : t,
          ),
        }));
        return;
      }
      if (inputPolicy === 'interrupt') {
        get().stopTask(taskId);
      }
    }

    const userMsg: TranscriptMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      timestamp: new Date().toISOString(),
      attachments,
      blocks: [{ type: 'text', text: trimmed }],
    };

    const history = task.messages.map((m) => ({
      role: m.role,
      content: m.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n'),
    }));

    set((s) => ({
      tasks: s.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              updatedAt: new Date().toISOString(),
              status: 'running',
              messages: [...t.messages, userMsg],
            }
          : t,
      ),
      ...(s.planMode
        ? {
            planByTask: {
              ...s.planByTask,
              [taskId]: {
                status: 'drafting' as const,
                text: '',
                feedback: s.planByTask[taskId]?.feedback,
                updatedAt: new Date().toISOString(),
                blockedTools: [],
              },
            },
          }
        : {}),
    }));

    const effectiveModelId = opts?.modelId || task.modelId || state.selectedModelId;
    if (!opts?.skipResetFallback) {
      activeTurnFallbackContext.set(taskId, {
        prompt: trimmed,
        attachments,
        triedModels: effectiveModelId ? [effectiveModelId] : [],
      });
    }

    const req = {
      sessionId: taskId,
      prompt: trimmed,
      modelId: effectiveModelId,
      effort: task.effort || state.selectedEffort,
      cwd: task.cwd,
      // Side tasks keep their inherited preset; the bridge clamps it to the parent's current preset anyway.
      permissionMode: task.sideTask ? (task.permissionMode ?? state.permissionMode) : state.permissionMode,
      planMode: get().planMode,
      ...(opts?.approvedPlan ? { approvedPlan: opts.approvedPlan } : {}),
      ...(opts?.goalAuto ? { goalAuto: true } : {}),
      ...(task.systemPrompt ? { systemPrompt: task.systemPrompt } : {}),
            ...(task.allowedTools?.length ? { allowedTools: task.allowedTools } : {}),
      attachments,
      history,
    };

    try {
      if (typeof window !== 'undefined' && window.qoder?.sessions) {
        await window.qoder.sessions.send(req);
      } else if (typeof window !== 'undefined' && window.qoder?.chat) {
        await window.qoder.chat.send(req);
      }
    } catch (err) {
      // S25: the bridge still runs a turn of this task (another window, a reload, a goal auto-turn):
      // the prompt goes to the queue instead of a second ACP prompt.
      if (!String(err instanceof Error ? err.message : err).includes('TURN_ACTIVE')) throw err;
      set((s) => ({
        tasks: s.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                status: 'running',
                messages: t.messages.filter((m) => m.id !== userMsg.id),
                queuedPrompts: [...t.queuedPrompts, { prompt: trimmed, attachments }],
              }
            : t,
        ),
      }));
    }
  },

  clearQueue: (taskId) =>
    set((s) => ({ tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, queuedPrompts: [] } : t)) })),

  removeQueued: (taskId, index) =>
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, queuedPrompts: t.queuedPrompts.filter((_, i) => i !== index) } : t)),
    })),

  stopTask: (taskId) => {
    useGoalStore.getState().stopLoop(taskId);
    if (typeof window !== 'undefined' && window.qoder?.sessions) {
      void window.qoder.sessions.stop(taskId);
    } else if (typeof window !== 'undefined' && window.qoder?.chat) {
      void window.qoder.chat.stop(taskId);
    }
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, status: 'idle', queuedPrompts: [] } : t)),
    }));
  },

  compactTask: async (taskId) => {
    if (typeof window === 'undefined' || !window.qoder?.sessions) return;
    const task = get().tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (isTaskBusy(task)) throw new Error(TURN_RUNNING_ERROR);
    await get().sendMessageToTask(taskId, '/compact');
  },

  clearTask: async (taskId) => {
    const task = get().tasks.find((t) => t.id === taskId);
    if (!task) throw new Error(`Unknown task ${taskId}`);
    if (isTaskBusy(task)) throw new Error(TURN_RUNNING_ERROR);
    const created = await get().createTask('', {
      workspaceId: task.workspaceId,
      cwd: task.cwd,
      skipSend: true,
      modelId: task.modelId,
      effort: task.effort,
      systemPrompt: task.systemPrompt,
      allowedTools: task.allowedTools,
      clearedFrom: task.id,
    });
    get().renameTask(created.id, task.title);
    return get().tasks.find((t) => t.id === created.id) ?? created;
  },

  exportTask: async (taskId, format = 'markdown') => {
    if (typeof window !== 'undefined' && window.qoder?.sessions) {
      return window.qoder.sessions.exportHistory(taskId, format);
    }
    return { saved: false, path: null };
  },

  applyStreamEvent: (ev) => {
    if (resyncBuffer && typeof (ev as SeqStreamEvent).seq === 'number') {
      resyncBuffer.push(ev);
      return;
    }
    // S25: an event still in a frame batch when the resync finished may already be in the replay
    if ('runId' in ev && resyncedRuns.size > 0) {
      const covered = resyncedRuns.get(ev.runId);
      const seq = (ev as SeqStreamEvent).seq;
      if (covered !== undefined && typeof seq === 'number' && seq <= covered) return;
      if (ev.type === 'done' || ev.type === 'error' || ev.type === 'aborted') resyncedRuns.delete(ev.runId);
    }
    if (ev.type === 'session_title') {
      set((s) => ({
        tasks: s.tasks.map((t) => (t.id === ev.sessionId ? { ...t, title: ev.title } : t)),
      }));
      return;
    }
    if (ev.type === 'config_options') {
      set((s) => ({
        ...(s.activeTaskId === ev.sessionId
          ? {
              activeAvailableEfforts: ev.availableEfforts,
              ...(ev.currentEffort ? { selectedEffort: ev.currentEffort } : {}),
            }
          : {}),
        tasks: s.tasks.map((t) =>
          t.id === ev.sessionId
            ? {
                ...t,
                availableEfforts: ev.availableEfforts,
                ...(ev.currentEffort ? { effort: ev.currentEffort } : {}),
              }
            : t,
        ),
      }));
      return;
    }
    if (ev.type === 'approval_resolved') {
      set((s) => {
        if (s.pendingApprovals[ev.sessionId]?.approvalId !== ev.approvalId) return {};
        const next = { ...s.pendingApprovals };
        delete next[ev.sessionId];
        return {
          pendingApprovals: next,
          tasks: s.tasks.map((t) => (t.id === ev.sessionId && t.status === 'waiting' ? { ...t, status: 'running' } : t)),
        };
      });
      return;
    }
    if (ev.type === 'goal_loop') {
      useGoalStore.getState().applyLoop(ev.sessionId, { state: ev.state, autoTurn: ev.autoTurn, maxAuto: ev.maxAuto });
      if (ev.state === 'continue') {
        useGoalStore.getState().scheduleContinue(ev.sessionId, () => {
          const task = get().tasks.find((t) => t.id === ev.sessionId);
          if (!task || isTaskBusy(task)) return;
          void get().sendMessageToTask(ev.sessionId, GOAL_CONTINUE_PROMPT, undefined, { goalAuto: true });
        });
      }
      return;
    }
    if (ev.type === 'plan_ready') {
      set((s) => {
        const prev = s.planByTask[ev.sessionId];
        return {
          planByTask: {
            ...s.planByTask,
            [ev.sessionId]: {
              status: 'ready',
              text: ev.text || '(The agent returned an empty plan.)',
              feedback: prev?.feedback,
              blockedTools: ev.blockedTools,
              updatedAt: new Date().toISOString(),
            },
          },
        };
      });
      return;
    }
    if (ev.type === 'aborted' || ev.type === 'error') {
      const prev = get().planByTask[ev.sessionId];
      const status = nextPlanStatus(prev?.status, 'turn_aborted');
      if (prev && status && status !== prev.status) {
        set((s) => ({ planByTask: { ...s.planByTask, [ev.sessionId]: { ...prev, status, updatedAt: new Date().toISOString() } } }));
      }
    }
    let nextQueuedToRun: { prompt: string; attachments?: MessageAttachment[] } | null = null;
    const windowFocused = mainWindowFocused;
    const isFocused = get().activeTaskId === ev.sessionId && windowFocused;
    const clearPending = ev.type === 'done' || ev.type === 'aborted' || ev.type === 'error';

    set((s) => {
      const nextApprovals = clearPending ? { ...s.pendingApprovals } : s.pendingApprovals;
      if (clearPending) {
        delete nextApprovals[ev.sessionId];
      }
      return {
        pendingApprovals: nextApprovals,
        tasks: s.tasks.map((t) => {
          if (t.id !== ev.sessionId) return t;
          const nextMessages = reduceStreamEventOnMessages(t.messages, ev, { modelId: t.modelId || undefined });
          let nextStatus = t.status;
          let nextPct = t.contextPercent;
          let nextQueue = t.queuedPrompts;
          let nextUnread = t.unread;

          // Turn totals sum every model call of the turn, so only goose's own context
          // report (used / size) moves the meter, down as well as up after compaction.
          let nextWindow = t.contextWindow;
          if (ev.type === 'usage') {
            const pct = contextPercentFromUsage(ev.context);
            if (pct !== null) nextPct = pct;
            // S20-I: goose's own context size (the model's context_limit).
            if (ev.context?.size && ev.context.size > 0) nextWindow = ev.context.size;
          }
          // S25: a turn the app started itself (automation run) shows as running with Stop
          if (ev.type === 'run_start' && t.status !== 'waiting') nextStatus = 'running';
          if (ev.type === 'done') {
            nextStatus = 'idle';
            if (!isFocused) {
              nextUnread = true;
              if (typeof window !== 'undefined' && window.qoder?.sessions) {
                void window.qoder.sessions.setUnread(ev.sessionId, true);
              }
            }
          } else if (ev.type === 'aborted') {
            nextStatus = 'idle';
          } else if (ev.type === 'error') {
            nextStatus = 'failed';
          }
          // S25 reliability: the queue drains on every terminal event; Stop clears it on purpose (stopTask).
          if (clearPending && t.queuedPrompts.length > 0) {
            nextQueuedToRun = t.queuedPrompts[0];
            nextQueue = t.queuedPrompts.slice(1);
          }

          return {
            ...t,
            status: nextStatus,
            unread: nextUnread,
            contextPercent: nextPct,
            contextWindow: nextWindow,
            updatedAt: new Date().toISOString(),
            messages: nextMessages,
            queuedPrompts: nextQueue,
          };
        }),
      };
    });

    if (ev.type === 'done') {
      const doneTask = get().tasks.find((x) => x.id === ev.sessionId);
      const budget = useBudgetStore.getState().budgetsByTask[ev.sessionId];
      if (doneTask && budget && hasActiveBudgetLimits(budget)) {
        const status = evaluateSessionBudget(
          budget,
          computeSessionBudgetUsage(doneTask.messages, budget.startedAt),
        );
        const notified = useBudgetStore.getState().notifiedState[ev.sessionId];
        if (status.level === 'exceeded' && !notified?.exceeded) {
          useBudgetStore.getState().markNotified(ev.sessionId, 'exceeded');
          useAppStore
            .getState()
            .pushToast(
              i18n.t(
                budget.mode === 'hard'
                  ? 's26.budget.hardExceededToast'
                  : 's26.budget.softExceededToast',
              ),
              budget.mode === 'hard' ? 'error' : 'info',
            );
        } else if (status.level === 'warn' && !notified?.warned) {
          useBudgetStore.getState().markNotified(ev.sessionId, 'warn');
          useAppStore.getState().pushToast(i18n.t('s26.budget.warn80Toast'), 'info');
        }
      }
    }

    if (ev.type === 'done' || ev.type === 'aborted') {
      activeTurnFallbackContext.delete(ev.sessionId);
    }

    if (nextQueuedToRun) {
      const queued: { prompt: string; attachments?: MessageAttachment[] } = nextQueuedToRun;
      void get().sendMessageToTask(ev.sessionId, queued.prompt, queued.attachments);
    } else if (ev.type === 'error') {
      const fbCtx = activeTurnFallbackContext.get(ev.sessionId);
      const errText = String(ev.error ?? '').toLowerCase();
      if (fbCtx && fbCtx.triedModels.length < 3 && !errText.includes('budget')) {
        const modelSettings = useSettingsStore.getState().settings.model;
        const availableIds = modelSettings.customModels
          .filter((m) => modelSettings.overrides[m.id]?.enabled !== false)
          .map((m) => m.id);
        const taskModelId = get().tasks.find((t) => t.id === ev.sessionId)?.modelId || get().selectedModelId;
        const nextModel = selectNextFallbackModel(taskModelId, fbCtx.triedModels, availableIds, loadFallbackConfig());
        if (nextModel) {
          fbCtx.triedModels.push(nextModel);
          set((s) => ({
            ...(s.activeTaskId === ev.sessionId ? { selectedModelId: nextModel } : {}),
            tasks: s.tasks.map((t) => (t.id === ev.sessionId ? { ...t, modelId: nextModel } : t)),
          }));
          useAppStore
            .getState()
            .pushToast(i18n.t('s26.fallback.switchedToast', { from: taskModelId || 'default', to: nextModel }), 'info');
          queueMicrotask(() => {
            void get().sendMessageToTask(ev.sessionId, fbCtx.prompt, fbCtx.attachments, {
              modelId: nextModel,
              skipResetFallback: true,
            });
          });
        } else {
          activeTurnFallbackContext.delete(ev.sessionId);
        }
      } else {
        activeTurnFallbackContext.delete(ev.sessionId);
      }
    }
  },

  seedMessagesForTest: (taskId, messages) =>
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, messages } : t)),
    })),

  appendLocalArtifactCard: (sessionId, artifact) =>
    set((s) => {
      const targetId =
        sessionId && sessionId !== '__composer__'
          ? sessionId
          : s.activeTaskId;
      if (!targetId) return s;
      const msg: TranscriptMessage = {
        id: `artifact-${artifact.id}`,
        role: 'assistant',
        blocks: [artifact],
        timestamp: artifact.createdAt,
        status: 'done',
      };
      const prevLocal = s.localArtifactsBySession[targetId] ?? [];
      return {
        localArtifactsBySession: {
          ...s.localArtifactsBySession,
          [targetId]: [...prevLocal, msg],
        },
        tasks: s.tasks.map((t) =>
          t.id === targetId ? { ...t, messages: [...t.messages, msg] } : t,
        ),
      };
    }),

  setTaskFileAccess: async (taskId, mode, acknowledge) => {
    const applied = await window.qoder.sessions.setFileAccess(taskId, mode, acknowledge);
    set((s) => ({ tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, fileAccess: applied } : t)) }));
  },

  renameTask: (taskId, title) => {
    const clean = title.trim();
    if (!clean) return;
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, title: clean } : t)),
    }));
    if (typeof window !== 'undefined' && window.qoder?.sessions) {
      void window.qoder.sessions.rename(taskId, clean);
    }
  },

  togglePinTask: (taskId) => {
    const target = get().tasks.find((t) => t.id === taskId);
    const nextPinned = !target?.pinned;
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, pinned: nextPinned } : t)),
    }));
    if (typeof window !== 'undefined' && window.qoder?.sessions) {
      void window.qoder.sessions.pin(taskId, nextPinned);
    }
  },

  toggleUnreadTask: (taskId, unread) => {
    const target = get().tasks.find((t) => t.id === taskId);
    const nextUnread = unread ?? !target?.unread;
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, unread: nextUnread } : t)),
    }));
    if (typeof window !== 'undefined' && window.qoder?.sessions) {
      void window.qoder.sessions.setUnread(taskId, nextUnread);
    }
  },

  archiveTask: (taskId) => {
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, archived: true } : t)),
      activeTaskId: s.activeTaskId === taskId ? null : s.activeTaskId,
    }));
    if (typeof window !== 'undefined' && window.qoder?.sessions) {
      void window.qoder.sessions.archive(taskId, true);
    }
  },

  markTaskArchived: (taskId) => {
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, archived: true } : t)),
      activeTaskId: s.activeTaskId === taskId ? null : s.activeTaskId,
    }));
  },

  unarchiveTask: (taskId) => {
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, archived: false } : t)),
    }));
    if (typeof window !== 'undefined' && window.qoder?.sessions) {
      void window.qoder.sessions.archive(taskId, false);
    }
  },

  hideTask: (taskId) => {
    const s = get();
    const index = s.tasks.findIndex((t) => t.id === taskId);
    if (index < 0) return null;
    const task = s.tasks[index];
    const remaining = s.tasks.filter((t) => t.id !== taskId);
    const nextActiveId = s.activeTaskId === taskId ? (remaining.find((t) => !t.archived)?.id ?? null) : s.activeTaskId;
    set({ tasks: remaining, activeTaskId: nextActiveId });
    if (nextActiveId && nextActiveId !== s.activeTaskId) void get().loadTask(nextActiveId).catch(() => undefined);
    return { task, index };
  },

  restoreTask: (task, index) => {
    set((s) => {
      if (s.tasks.some((t) => t.id === task.id)) return {};
      const tasks = [...s.tasks];
      tasks.splice(Math.min(index, tasks.length), 0, task);
      return { tasks };
    });
  },

  deleteTask: (taskId) => {
    let nextActiveId: string | null = null;
    const removed = get().tasks.find((t) => t.id === taskId);
    if (removed) {
      for (const msg of removed.messages) {
        for (const att of msg.attachments ?? []) {
          if (att.previewUrl?.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
            try {
              URL.revokeObjectURL(att.previewUrl);
            } catch {
              // Ignore object URL revocation failures
            }
          }
        }
      }
    }
    set((s) => {
      const remaining = s.tasks.filter((t) => t.id !== taskId);
      if (s.activeTaskId === taskId) {
        nextActiveId = remaining.find((t) => !t.archived)?.id ?? null;
      } else {
        nextActiveId = s.activeTaskId;
      }
      return {
        tasks: remaining,
        activeTaskId: nextActiveId,
      };
    });
    if (typeof window !== 'undefined' && window.qoder?.sessions) {
      void window.qoder.sessions.delete(taskId);
    }
    if (nextActiveId && nextActiveId !== taskId) {
      void get().loadTask(nextActiveId).catch(() => undefined);
    }
  },

  clearArchivedTasks: () => {
    set((s) => ({
      tasks: s.tasks.filter((t) => !t.archived),
    }));
    if (typeof window !== 'undefined' && window.qoder?.sessions) {
      void window.qoder.sessions.clearArchived();
    }
  },

  setPermissionMode: (mode) => {
    const activeId = get().activeTaskId;
    set((s) => ({
      permissionMode: mode,
      tasks: activeId ? s.tasks.map((t) => (t.id === activeId ? { ...t, permissionMode: mode } : t)) : s.tasks,
    }));
    if (activeId && typeof window !== 'undefined' && window.qoder?.sessions) {
      void window.qoder.sessions.updateRuntime(activeId, { permissionMode: mode });
    }
  },
  togglePlanMode: () => set((s) => ({ planMode: !s.planMode })),

  setSelectedModel: (modelId) => {
    const activeId = get().activeTaskId;
    set((s) => ({
      selectedModelId: modelId,
      activeAvailableEfforts: undefined,
      ...(activeId ? {} : { selectedEffort: resolveDraftEffort(useSettingsStore.getState().settings.model, modelId || undefined) }),
      tasks: s.tasks.map((t) =>
        t.id === activeId
          ? {
              ...t,
              modelId,
              availableEfforts: undefined,
              contextWindow: contextWindowForModel(modelId, useSettingsStore.getState().settings.model.customModels),
            }
          : t,
      ),
    }));
    if (activeId && typeof window !== 'undefined' && window.qoder?.sessions) {
      void window.qoder.sessions.updateRuntime(activeId, { modelId });
    }
    if (typeof window !== 'undefined' && window.qoder?.settings) {
      void useSettingsStore.getState().update({ model: { defaultModelId: modelId } });
    }
  },

  setSelectedEffort: (effort) => {
    const activeId = get().activeTaskId;
    set((s) => ({
      selectedEffort: effort,
      tasks: s.tasks.map((t) => (t.id === activeId ? { ...t, effort } : t)),
    }));
    if (activeId && typeof window !== 'undefined' && window.qoder?.sessions) {
      void window.qoder.sessions.updateRuntime(activeId, { reasoningEffort: effort });
    }
    if (typeof window !== 'undefined' && window.qoder?.settings) {
      void useSettingsStore.getState().update({ model: { defaultReasoningEffort: effort } });
    }
  },

  setPendingApproval: (req) =>
    set((s) => ({
      pendingApprovals: { ...s.pendingApprovals, [req.sessionId]: req },
      tasks: s.tasks.map((t) => (t.id === req.sessionId ? { ...t, status: 'waiting' } : t)),
    })),

  respondApproval: async (sessionId, approvalId, decision) => {
    set((s) => {
      const next = { ...s.pendingApprovals };
      delete next[sessionId];
      return {
        pendingApprovals: next,
        tasks: s.tasks.map((t) =>
          t.id === sessionId && t.status === 'waiting' ? { ...t, status: 'running' } : t,
        ),
      };
    });
    if (typeof window !== 'undefined' && window.qoder?.tools) {
      await window.qoder.tools.respondApproval(approvalId, decision);
    }
  },

  setPendingAskUser: (req) => set({ pendingAskUser: req }),

  respondAskUser: async (response) => {
    const current = get().pendingAskUser;
    if (!current) return;
    set({ pendingAskUser: null });
    if (typeof window !== 'undefined' && window.qoder?.tools?.respondAskUser) {
      await window.qoder.tools.respondAskUser(current.requestId, response);
    }
  },

  setProcessesSnapshot: (processes) => set({ backgroundProcesses: processes }),

  setSessionTodos: (sessionId, todos) =>
    set((s) => ({
      todosByTask: { ...s.todosByTask, [sessionId]: todos },
    })),

  killBackgroundProcess: (id) => {
    if (typeof window !== 'undefined' && window.qoder?.processes?.kill) {
      void window.qoder.processes.kill(id);
    }
  },

  setQuickNotesText: (text) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('skein.quickNotes', text);
      }
    } catch {
      // Ignore storage errors
    }
    set({ quickNotesText: text });
  },

  addAutomation: (item) =>
    set((s) => ({
      automations: [{ ...item, id: `auto-${Date.now()}` }, ...s.automations],
    })),

  toggleAutomation: (id) =>
    set((s) => ({
      automations: s.automations.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a)),
    })),

  deleteAutomation: (id) =>
    set((s) => ({
      automations: s.automations.filter((a) => a.id !== id),
    })),

  taskDisabledSkills: {},

  toggleTaskSkill: (taskId, slug) =>
    set((s) => {
      const prevList = s.taskDisabledSkills[taskId] ?? [];
      const exists = prevList.includes(slug);
      const nextList = exists ? prevList.filter((x) => x !== slug) : [...prevList, slug];
      return {
        taskDisabledSkills: {
          ...s.taskDisabledSkills,
          [taskId]: nextList,
        },
      };
    }),
}));

// S20-I: when a model's context window changes in Add model / Manage Models, its tasks follow at once
// (the main process rewrote goose's provider file; goose confirms the size on the next turn).
if (typeof window !== 'undefined') {
  let lastModels = useSettingsStore.getState().settings.model.customModels;
  useSettingsStore.subscribe((state) => {
    const models = state.settings.model.customModels;
    if (models === lastModels) return;
    lastModels = models;
    const byId = new Map(models.map((m) => [m.id, contextWindowForModel(m.id, models)]));
    useSessionStore.setState((s) => {
      let changed = false;
      const tasks = s.tasks.map((t) => {
        const w = t.modelId ? byId.get(t.modelId) : undefined;
        if (w === undefined || w === t.contextWindow) return t;
        changed = true;
        return { ...t, contextWindow: w };
      });
      return changed ? { tasks } : {};
    });
  });
}

// S24-K: the composer's preset follows the active task (its own preset, or the default for a new task).
if (typeof window !== 'undefined') {
  const defaultPreset = (): PermissionMode => useSettingsStore.getState().settings.permissions?.defaultPreset ?? 'askEveryTime';
  useSessionStore.subscribe((s, prev) => {
    const task = s.activeTaskId ? s.tasks.find((t) => t.id === s.activeTaskId) : undefined;
    const prevTask = prev.activeTaskId ? prev.tasks.find((t) => t.id === prev.activeTaskId) : undefined;
    if (s.activeTaskId === prev.activeTaskId && task?.permissionMode === prevTask?.permissionMode) return;
    const want = task?.permissionMode ?? (s.activeTaskId ? s.permissionMode : defaultPreset());
    if (want !== s.permissionMode) useSessionStore.setState({ permissionMode: want });
  });
  let lastDefault = useSettingsStore.getState().settings.permissions?.defaultPreset;
  useSettingsStore.subscribe((state) => {
    const d = state.settings.permissions?.defaultPreset;
    if (d === lastDefault) return;
    lastDefault = d;
    if (!useSessionStore.getState().activeTaskId && d) useSessionStore.setState({ permissionMode: d });
  });
}
