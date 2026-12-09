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

export interface BackgroundProcessInfo {
  id: string;
  sessionId: string;
  command: string;
  cwd: string;
  pid: number;
  status: 'running' | 'done' | 'failed';
  exitCode: number | null;
  output: string;
  startedAt: string;
  endedAt?: string;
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
