/**
 * Skein plan mode (S16-4 block A). Goose 1.62 has no plan/read-only session mode (see docs/S16-4-PLAN-MODE.md),
 * so the bridge switches the session to `approve` while a plan is drafted and answers every permission
 * request itself with this policy: read-only tools run, anything that can mutate is rejected.
 * Subagent permission requests arrive with the parent's sessionId, so the lock covers the whole task.
 */

export type PlanStatus = 'drafting' | 'ready' | 'rejected' | 'approved' | 'discarded';

export interface PlanState {
  status: PlanStatus;
  text: string;
  feedback?: string;
  updatedAt: string;
  blockedTools: string[];
}

export interface PlanDecision {
  allow: boolean;
  reason: string;
}

const READ_ONLY_TOOL_NAMES = new Set([
  'read',
  'load',
  'load_skill',
  'list_skills',
  'search_code',
  'index_status',
  'glob',
  'grep',
  'fetch',
  'tree',
  'ls',
  'list',
  'list_files',
  'list_directory',
  'read_file',
  'read_text_file',
  'read_multiple_files',
  'get_file_info',
  'search_files',
  'search',
  'web_search',
  'search_web',
  'image_search',
  'search_images',
  'todo_write',
  'todo_read',
  'ask_user',
  'analyze',
  'retrieve_memories',
  'resolve-library-id',
  'query-docs',
  'get-library-docs',
  'list_windows',
  'read_document',
  'extract_text',
  'browser_snapshot',
  'browser_navigate',
  'delegate',
]);

const MUTATING_HINT = /(write|edit|create|delete|remove|rename|move|patch|replace|insert|update|upsert|append|save|apply|install|exec|run|shell|bash|powershell|command|commit|push|kill|launch|click|type_text|press|generate|reindex|store|forget|clear)/i;

const SHELL_TOOL = /(^|__)(shell|bash|powershell|exec|run_command|terminal)$/i;

const READ_ONLY_COMMANDS = new Set([
  'ls', 'dir', 'cat', 'type', 'head', 'tail', 'more', 'less', 'wc', 'pwd', 'echo', 'tree', 'stat', 'file', 'du', 'df',
  'rg', 'grep', 'findstr', 'find', 'where', 'which', 'whoami', 'date', 'env', 'printenv', 'uname', 'hostname',
  'node', 'python', 'python3', 'jq', 'sort', 'uniq', 'cut', 'diff', 'cmp', 'md5sum', 'sha256sum',
  'get-childitem', 'gci', 'get-content', 'gc', 'select-string', 'sls', 'get-item', 'gi', 'get-location', 'gl',
  'test-path', 'resolve-path', 'get-filehash', 'measure-object', 'get-command', 'get-process', 'gps', 'get-date',
  'select-object', 'where-object', 'format-table', 'format-list', 'out-string', 'convertfrom-json',
]);

const READ_ONLY_GIT = new Set(['status', 'log', 'diff', 'show', 'branch', 'blame', 'ls-files', 'rev-parse', 'remote', 'describe', 'grep', 'shortlog', 'tag']);

const INTERPRETER_FLAGS: Record<string, RegExp> = {
  node: /^\s*node\s+(--version|-v)\s*$/i,
  python: /^\s*python3?\s+(--version|-V)\s*$/i,
  python3: /^\s*python3?\s+(--version|-V)\s*$/i,
};

/** Bare tool name without the `<extension>__` prefix Goose adds. */
export function baseToolName(toolName: string): string {
  const idx = toolName.lastIndexOf('__');
  return (idx >= 0 ? toolName.slice(idx + 2) : toolName).trim().toLowerCase();
}

function extractCommand(rawInput: unknown): string {
  if (typeof rawInput === 'string') return rawInput;
  if (rawInput && typeof rawInput === 'object') {
    const o = rawInput as Record<string, unknown>;
    for (const key of ['command', 'cmd', 'script', 'commandLine']) {
      if (typeof o[key] === 'string') return o[key] as string;
    }
  }
  return '';
}

/** One shell segment is read-only when its program is on the allowlist and it has no side-effect flags. */
function isReadOnlySegment(segment: string): boolean {
  const trimmed = segment.trim();
  if (!trimmed) return true;
  const tokens = trimmed.split(/\s+/);
  const program = tokens[0].replace(/^["']|["']$/g, '').replace(/\.exe$/i, '').toLowerCase();
  if (program === 'git') {
    const sub = (tokens[1] ?? '').toLowerCase();
    if (!READ_ONLY_GIT.has(sub)) return false;
    if (sub === 'branch' || sub === 'tag' || sub === 'remote') {
      return tokens.slice(2).every((t) => /^-(-list|l|a|v|vv|r)$/.test(t) || t === '--show-current');
    }
    return true;
  }
  if (!READ_ONLY_COMMANDS.has(program)) return false;
  if (INTERPRETER_FLAGS[program]) return INTERPRETER_FLAGS[program].test(trimmed);
  if (program === 'find' && /\s-(delete|exec|execdir|ok|fprint)/i.test(trimmed)) return false;
  return true;
}

/** True when every segment of the command only reads: no redirection into files, no mutating program. */
export function isReadOnlyShellCommand(command: string): boolean {
  const cmd = command.trim();
  if (!cmd) return false;
  if (/(^|[^0-9&])>>?(?!\s*&?\s*(\$null|nul|\/dev\/null)\b)/i.test(cmd.replace(/2>&1/g, ''))) return false;
  if (/`|\$\(/.test(cmd)) return false;
  return cmd.split(/\|\||&&|[|;&\n]/).every(isReadOnlySegment);
}

/** The plan-mode policy for one permission request (tool name as Goose reports it + raw input). */
export function decidePlanModeTool(toolName: string, rawInput?: unknown): PlanDecision {
  const name = baseToolName(toolName);
  if (!name) return { allow: false, reason: 'unknown tool' };
  if (SHELL_TOOL.test(toolName) || SHELL_TOOL.test(name)) {
    const command = extractCommand(rawInput);
    return isReadOnlyShellCommand(command)
      ? { allow: true, reason: 'read-only shell command' }
      : { allow: false, reason: 'shell command can change files' };
  }
  if (READ_ONLY_TOOL_NAMES.has(name)) return { allow: true, reason: 'read-only tool' };
  if (/^(read|get|list|search|find|query|show|view|inspect|describe|stat|lookup|fetch)([_-]|$)/.test(name) && !MUTATING_HINT.test(name.replace(/^(read|get|list|search|find|query|show|view|inspect|describe|stat|lookup|fetch)/, ''))) {
    return { allow: true, reason: 'read-only tool' };
  }
  return { allow: false, reason: MUTATING_HINT.test(name) ? 'tool can change files or state' : 'tool is not known to be read-only' };
}

/** Pulls the tool name out of an ACP permission request title ("write · C:\\…") or rawInput. */
export function toolNameFromPermissionTitle(title: string | undefined): string {
  if (!title) return '';
  return title.split('·')[0].trim();
}

export const PLAN_MODE_SYSTEM_NOTE = [
  'Skein plan mode is ON.',
  'Do not change anything yet: write, edit, delete, shell commands that modify files and other mutating tools are blocked until the user approves a plan.',
  'You may read files, search and fetch to understand the task.',
  'Answer with a concise, numbered implementation plan (files to touch, steps, risks) and stop. The user will approve or reject it.',
].join('\n');

export function approvedPlanSystemNote(plan: string): string {
  return ['The user approved this plan. Follow it; if something must change, say so first.', '', plan.trim()].join('\n');
}

export const PLAN_APPROVED_PROMPT = 'Plan approved. Implement it now.';

export function buildPlanRevisionPrompt(feedback: string): string {
  const fb = feedback.trim();
  return fb
    ? `Revise the plan. What to change: ${fb}`
    : 'Revise the plan: the previous one was rejected. Propose a different plan.';
}

export type PlanEvent = 'turn_start' | 'turn_done' | 'turn_aborted' | 'approve' | 'reject' | 'revise' | 'exit';

/** Plan card state machine kept per task in the renderer. */
export function nextPlanStatus(current: PlanStatus | undefined, event: PlanEvent): PlanStatus | undefined {
  switch (event) {
    case 'turn_start':
    case 'revise':
      return 'drafting';
    case 'turn_done':
      return current === 'drafting' ? 'ready' : current;
    case 'turn_aborted':
      return current === 'drafting' ? 'discarded' : current;
    case 'approve':
      return current === 'ready' || current === 'rejected' ? 'approved' : current;
    case 'reject':
      return current === 'ready' ? 'rejected' : current;
    case 'exit':
      return undefined;
    default:
      return current;
  }
}
