import type { ThinkingEffort } from './settings';

export type ToolCallStatus = 'running' | 'done' | 'failed' | 'aborted';

export interface ToolImageAttachment {
  url: string;
  width?: number;
  height?: number;
  label?: string;
}

export interface ToolDiff {
  filePath: string;
  before: string;
  after: string;
}

export interface SubagentRef {
  /** Goose session id of the delegate (from `_meta.goose.subagentSessionId`). */
  subagentSessionId?: string;
  source?: string;
  instructions?: string;
  model?: string;
}

export interface ToolCallItem {
  id: string;
  name: string;
  summary: string;
  input?: Record<string, unknown>;
  output?: string;
  error?: string;
  status: ToolCallStatus;
  durationMs?: number;
  diff?: ToolDiff;
  images?: ToolImageAttachment[];
  subagent?: SubagentRef;
  /** Goose extension that owns the tool (`_meta.goose.toolCall.extensionName` or the `<ext>__` prefix). */
  extension?: string;
  /** Tool name as Goose reported it, before UI normalization (`load_skill`, `web-search__search`). */
  rawName?: string;
  /** Wall-clock start (ms). */
  startedAt?: number;
  /** First `locations[].path` of the result (file the tool touched). */
  artifactPath?: string;
  /** Model id that executed this tool call (when reported or inherited from turn). */
  model?: string;
}

export interface TurnMetrics {
  startedAt: number;
  firstTokenAt?: number;
  finishedAt?: number;
  retryCount?: number;
  modelId?: string;
}

export type ContentBlock =
  | {
      type: 'thinking';
      phrase: string;
      text: string;
      active: boolean;
      durationMs?: number;
    }
  | {
      type: 'tool_group';
      id: string;
      status: 'running' | 'done';
      startedAt: number;
      durationSec?: number;
      tools: ToolCallItem[];
    }
  | {
      type: 'text';
      text: string;
    }
  | {
      type: 'notice';
      kind: NoticeKind;
      text: string;
    }
  | {
      type: 'artifact';
      artifactKind: 'annotated-image' | 'interactive-ui' | 'manual-file';
      id: string;
      path: string;
      name: string;
      sourcePath?: string;
      title?: string;
      size?: number;
      annotationCount?: number;
      createdAt: string;
    };

export type NoticeKind = 'compaction' | 'retry' | 'attachment' | 'plan' | 'goal' | 'policy';

export interface MessageAttachment {
  id: string;
  name: string;
  /** 'folder' (S18-J): attached read-only; contextText holds its manifest. */
  kind: 'file' | 'image' | 'video' | 'folder';
  path?: string;
  size?: number;
  mimeType?: string;
  previewUrl?: string;
  contextText?: string;
  /** Folder attachments: files listed in the manifest, and whether the listing hit its limit. */
  fileCount?: number;
  truncated?: boolean;
  /** S20-B: sent to the agent as a local path with a manifest (read-only), not as content. */
  byPath?: boolean;
  mtimeMs?: number;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd?: number;
}

/** Current context occupancy as goose reports it in ACP usage_update (drops after compaction). */
export interface ContextUsage {
  used: number;
  size: number;
}

/** Whole percent of the context window in use; null when goose did not report a window size. */
export function contextPercentFromUsage(ctx: ContextUsage | undefined): number | null {
  if (!ctx || !(ctx.size > 0) || !(ctx.used >= 0)) return null;
  return Math.min(100, Math.round((ctx.used / ctx.size) * 100));
}

export interface TranscriptMessage {
  id: string;
  role: 'user' | 'assistant';
  blocks: ContentBlock[];
  attachments?: MessageAttachment[];
  timestamp: string;
  usage?: TokenUsage;
  status?: 'streaming' | 'done' | 'aborted' | 'error';
  errorMessage?: string;
  isSidechain?: boolean;
  metrics?: TurnMetrics;
}

export interface SendChatRequest {
  sessionId: string;
  prompt: string;
  modelId: string;
  effort: ThinkingEffort;
  cwd?: string;
  permissionMode: 'askEveryTime' | 'autoApprove' | 'fullAccess';
  planMode?: boolean;
  /** Set once when the user approves a plan: kept as a system note for the rest of the task. */
  approvedPlan?: string;
  systemPrompt?: string;
  allowedTools?: string[];
  attachments?: MessageAttachment[];
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  /** S24-K: a turn the goal loop sent, not the user. */
  goalAuto?: boolean;
}

export type StreamEvent =
  | { type: 'goal_loop'; sessionId: string; state: import('./goal').GoalLoopState; autoTurn: number; maxAuto: number }
  | { type: 'run_start'; sessionId: string; runId: string; messageId: string }
  | { type: 'thinking_start'; sessionId: string; runId: string; messageId: string; phrase: string }
  | { type: 'thinking_delta'; sessionId: string; runId: string; messageId: string; delta: string }
  | { type: 'tool_start'; sessionId: string; runId: string; messageId: string; groupId: string; tool: ToolCallItem }
  | {
      type: 'tool_end';
      sessionId: string;
      runId: string;
      messageId: string;
      groupId: string;
      toolId: string;
      status: ToolCallStatus;
      output?: string;
      error?: string;
      durationMs?: number;
      diff?: ToolDiff;
      artifactPath?: string;
      images?: ToolImageAttachment[];
      subagentSessionId?: string;
    }
  /** S25-K: output so far of a running tool (ACP in_progress updates); replaced by tool_end. */
  | { type: 'tool_progress'; sessionId: string; runId: string; messageId: string; groupId: string; toolId: string; output: string }
  | { type: 'text_delta'; sessionId: string; runId: string; messageId: string; delta: string }
  | { type: 'session_title'; sessionId: string; title: string }
  | {
      type: 'config_options';
      sessionId: string;
      availableEfforts: ThinkingEffort[] | null;
      currentEffort?: ThinkingEffort;
    }
  | { type: 'usage'; sessionId: string; runId: string; messageId: string; usage: TokenUsage; context?: ContextUsage }
  | { type: 'notice'; sessionId: string; runId: string; messageId: string; kind: NoticeKind; text: string }
  /** S24: an approval the bridge closed on its own (timeout); the banner goes away. */
  | { type: 'approval_resolved'; sessionId: string; approvalId: string; outcome: 'timeout' | 'cancelled' }
  | { type: 'done'; sessionId: string; runId: string; messageId: string; usage?: TokenUsage }
  | { type: 'plan_ready'; sessionId: string; runId: string; messageId: string; text: string; blockedTools: string[] }
  | { type: 'aborted'; sessionId: string; runId: string; messageId: string }
  | { type: 'error'; sessionId: string; runId: string; messageId: string; error: string };
