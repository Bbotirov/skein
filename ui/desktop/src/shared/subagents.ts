export type SubagentStatus = 'running' | 'completed' | 'failed' | 'interrupted';

export type SubagentActivityKind = 'thought' | 'tool' | 'message' | 'final';

export interface SubagentActivityItem {
  id: string;
  kind: SubagentActivityKind;
  /** Thought / message / final answer text. */
  text?: string;
  /** Normalized tool name (Write, Bash, …) for kind === 'tool'. */
  toolName?: string;
  rawToolName?: string;
  summary?: string;
  args?: Record<string, unknown>;
  result?: string;
  toolStatus?: 'running' | 'done' | 'failed';
  at?: number;
}

export interface SubagentActivity {
  parentSessionId: string;
  subagentSessionId: string;
  status: SubagentStatus;
  /** Why the status was chosen: parent verdict, final_output, run state, Stop… */
  statusSource: 'parent' | 'final_output' | 'running' | 'stopped' | 'no_result' | 'unavailable';
  instructions?: string;
  model?: string;
  startedAt?: number;
  endedAt?: number;
  toolCallCount: number;
  items: SubagentActivityItem[];
  finalOutput?: string;
  error?: string;
  fetchedAt: number;
}

export interface LocalSubagentProfile {
  name: string;
  description?: string;
  model?: string;
  instructions?: string;
  file: string;
  /** Directory the profile came from, relative to the workspace (.agents/agents, .goose/agents, .claude/agents). */
  origin: string;
}

export interface LocalSubagentProfileInput {
  name: string;
  description?: string;
  model?: string;
  instructions: string;
  /** Existing file path when editing; omitted when creating. */
  previousFile?: string;
  /** Relative folder inside workspace from LOCAL_AGENT_DIRS; defaults to '.agents/agents'. */
  origin?: string;
}
