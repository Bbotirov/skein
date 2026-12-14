import type { ContentBlock, MessageAttachment, TokenUsage, TranscriptMessage } from './chat';
import type { AgentEngineType, ThinkingEffort } from './settings';

export interface SessionEngineBinding {
  engineId: AgentEngineType;
  engineSessionId: string;
  cwd: string;
  syncedMessageCount?: number;
  updatedAt: string;
}

export function slugifyPath(cwd: string): string {
  const trimmed = cwd.trim();
  if (!trimmed) return 'no-workspace';
  const withoutTrailing = trimmed.replace(/[\\/]+$/, '');
  if (!withoutTrailing) return 'root';
  return withoutTrailing.replace(/[:\\/]/g, '-');
}

export interface WorkspaceDirectoriesRecord {
  type: 'workspace-directories';
  sessionId: string;
  directories: string[];
}

export interface RuntimeConfigRecord {
  type: 'runtime-config';
  sessionId: string;
  model: string;
  reasoningEffort: ThinkingEffort;
  contextWindow: number;
  generation: number;
  timestamp: string;
}

export interface UserRecord {
  type: 'user';
  uuid: string;
  timestamp: string;
  message: { role: 'user'; content: string };
  permissionMode: 'askEveryTime' | 'autoApprove' | 'fullAccess';
  origin: 'desktop';
  promptId: string;
  humanInput: boolean;
  requestSetId: string;
  businessModelKey: string;
  businessIdentity: 'local';
  parentUuid: string | null;
  isSidechain: boolean;
  cwd: string;
  sessionId: string;
  userType: 'local';
  entrypoint: 'qoder-vibe';
  version: string;
  gitBranch: string;
}

export interface AttachmentRecord {
  type: 'attachment';
  attachment: MessageAttachment;
  uuid: string;
  timestamp: string;
  parentUuid: string | null;
  isSidechain: boolean;
  cwd: string;
  sessionId: string;
}

export interface AssistantRecord {
  type: 'assistant';
  message: {
    role: 'assistant';
    content: ContentBlock[];
    usage?: TokenUsage;
  };
  uuid: string;
  timestamp: string;
  parentUuid: string | null;
  isSidechain: boolean;
  sessionId: string;
  status?: 'done' | 'aborted' | 'error';
  errorMessage?: string;
}

export interface ActiveLeafRecord {
  type: 'active-leaf';
  leaf: string;
  uuid: string;
  timestamp: string;
  sessionId: string;
}

export type SessionRecord =
  | WorkspaceDirectoriesRecord
  | RuntimeConfigRecord
  | UserRecord
  | AttachmentRecord
  | AssistantRecord
  | ActiveLeafRecord;

export interface SessionStateFile {
  sessionId: string;
  title: string;
  workspaceId: string | null;
  cwd: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
  pinned: boolean;
  unread: boolean;
  archived: boolean;
  isSideTask?: boolean;
  parentSessionId?: string | null;
  isBranch?: boolean;
  fileAccess?: 'workspace' | 'all';
  permissionMode?: 'askEveryTime' | 'autoApprove' | 'fullAccess';
  readOnlyRoots?: string[];
  /** S18-I: "Agent: X" / "Team: X" chosen on the New Task home. */
  agentLabel?: string;
  /** S22a-A: the task runs inside a Skein-managed git worktree (`cwd` is the worktree folder). */
  worktreeId?: string;
  worktreeName?: string;
  worktreeBranch?: string;
  worktreeRepoPath?: string;
  /** S22a-C: side task tab of parentSessionId (separate from forks, which set isSideTask only). */
  sideTask?: boolean;
  sideClosed?: boolean;
  sideContext?: string;
  systemPrompt?: string;
  allowedTools?: string[];
  draft?: string;
  modelId: string;
  reasoningEffort: ThinkingEffort;
  contextWindow: number;
  generation: number;
  contextPercent: number;
  engineBinding?: SessionEngineBinding;
}

export interface SessionSummary extends SessionStateFile {
  messageCount: number;
  availableEfforts?: ThinkingEffort[] | null;
}

export interface SessionDetail extends SessionSummary {
  messages: TranscriptMessage[];
  sidechainCount: number;
  /** S25: a turn of this task is running in the bridge; `messages` is the last loaded transcript. */
  liveTurn?: boolean;
}

export interface SearchHit {
  kind: 'chat' | 'file';
  id: string;
  title: string;
  subtitle: string;
  sessionId?: string;
  filePath?: string;
}
