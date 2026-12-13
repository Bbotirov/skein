import type { ApprovalRequest } from './tools';

export interface DryRunSummary {
  operation: string;
  targets: string[];
  commandPreview: string;
  reversible: boolean;
  riskNote: string;
}

const TARGET_KEYS = ['path', 'file_path', 'file', 'target', 'cwd', 'directory', 'dir', 'url'] as const;
const DESTRUCTIVE_RE = /\b(rm\s+-r|rm\s+-f|del\s+\/|rmdir|remove-item|format|drop\s+table|truncate|git\s+reset\s+--hard|git\s+clean)\b/i;

/** Extracts structured dry-run prediction metadata from an approval request without executing anything. */
export function buildDryRunSummary(approval: ApprovalRequest | null | undefined): DryRunSummary {
  if (!approval) {
    return { operation: 'tool_call', targets: [], commandPreview: '', reversible: true, riskNote: '' };
  }
  const input = approval.input ?? {};
  const toolLower = (approval.toolName ?? '').toLowerCase();

  const targets: string[] = [];
  for (const key of TARGET_KEYS) {
    const val = input[key];
    if (typeof val === 'string' && val.trim() && !targets.includes(val.trim())) {
      targets.push(val.trim());
    }
  }
  if (Array.isArray(input.paths)) {
    for (const item of input.paths) {
      if (typeof item === 'string' && item.trim() && !targets.includes(item.trim())) {
        targets.push(item.trim());
      }
    }
  }
  if (approval.cwd && !targets.includes(approval.cwd)) {
    targets.push(approval.cwd);
  }

  const rawCommand =
    (typeof input.command === 'string' && input.command) ||
    (typeof input.cmd === 'string' && input.cmd) ||
    approval.preview ||
    approval.summary ||
    '';

  const hasDestructiveRisk =
    (approval.risks?.some((r) => r.kind === 'destructive' || r.kind === 'remote-exec') ?? false) ||
    approval.riskLevel === 'dangerous' ||
    DESTRUCTIVE_RE.test(rawCommand) ||
    /delete|remove|rm\b|truncate/.test(toolLower);

  let operation = 'tool_call';
  if (/shell|bash|cmd|powershell|terminal|exec|run/.test(toolLower)) operation = 'command_exec';
  else if (/write|edit|patch|create|str_replace/.test(toolLower)) operation = 'file_write';
  else if (/delete|remove|unlink/.test(toolLower)) operation = 'file_delete';
  else if (/fetch|web|http|browser|navigate/.test(toolLower)) operation = 'network_request';

  return {
    operation,
    targets,
    commandPreview: rawCommand.slice(0, 400),
    reversible: !hasDestructiveRisk,
    riskNote: approval.reason || approval.summary || '',
  };
}
