export type ToolRiskClass = 'read' | 'write' | 'exec' | 'network' | 'plan';

export interface ToolSchemaDefinition {
  name: string;
  description: string;
  riskClass: ToolRiskClass;
  parameters: Record<string, unknown>;
}

export type ApprovalRiskLevel = 'normal' | 'dangerous';

export type ApprovalDecision =
  | 'allow_once'
  | 'allow_session'
  | 'allow_always'
  | 'deny'
  | 'reject_once'
  | 'reject_always';

export interface ApprovalOptionInfo {
  optionId: string;
  name?: string;
  kind?: string;
}

export interface ApprovalRequest {
  approvalId: string;
  sessionId: string;
  runId: string;
  toolName: string;
  summary: string;
  riskLevel: ApprovalRiskLevel;
  reason: string;
  input: Record<string, unknown>;
  options?: ApprovalOptionInfo[];
  createdAt: string;
}

/** An agent tool call reported over ACP, shown in the Processes panel. */
export interface BackgroundProcessInfo {
  id: string;
  sessionId: string;
  toolCallId: string;
  toolName: string;
  command: string;
  cwd: string;
  pid: number | null;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  exitCode: number | null;
  output: string;
  startedAt: string;
  endedAt?: string;
  durationMs?: number;
}

export interface TodoItem {
  id: string;
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
}

export interface AskUserOption {
  label: string;
  description?: string;
}

export interface AskUserRequest {
  requestId: string;
  sessionId?: string;
  header?: string;
  question: string;
  options: AskUserOption[];
  multiSelect?: boolean;
  allowCustom?: boolean;
}

export interface AskUserResponse {
  cancelled: boolean;
  selectedOptions: string[];
  customText?: string;
}
