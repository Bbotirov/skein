import path from 'node:path';

export type FileAccessMode = 'workspace' | 'all';

export interface FileAccessPolicy {
  cwd: string;
  mode: FileAccessMode;
  /** Attached folders: readable in any mode, never writable. */
  readOnlyRoots?: string[];
  /** Exact files outside the folder this task may also write (the Create plugin task: Skein settings.json). */
  writableFiles?: string[];
}

export type FileAccessVerdict = { allowed: true } | { allowed: false; reason: string };

const PATH_KEYS = new Set([
  'path',
  'paths',
  'file',
  'files',
  'file_path',
  'filepath',
  'filePath',
  'target',
  'target_file',
  'source',
  'destination',
  'dest',
  'dir',
  'directory',
  'root',
  'cwd',
  'working_dir',
  'workdir',
  'old_path',
  'new_path',
]);

const WRITE_TOOL = /(write|edit|create|delete|remove|rename|move|patch|replace|insert|append|save|apply|mkdir|copy|upload)/;
const READ_ONLY_EDITOR_COMMANDS = new Set(['view', 'read', 'list']);
const SHELL_TOOL = /^(shell|bash|powershell|exec|run_command|terminal|cmd)$/;
/** Commands that change files; if one appears, every absolute path in the command counts as a write target. */
const SHELL_WRITE =
  /(>|\b(set-content|add-content|out-file|new-item|remove-item|copy-item|move-item|rename-item|clear-content|rm|rmdir|del|erase|cp|copy|mv|move|ren|mkdir|md|touch|tee|truncate|chmod|chown|ln|sed\s+-i|xcopy|robocopy)\b)/i;
const ABS_PATH = /(?:^|[\s"'=(,;|&<>])((?:[A-Za-z]:[\\/]|\\\\|~[\\/]|\/(?!\/))[^\s"'|&;<>()]*)/g;

function toolBase(toolName: string): string {
  const t = toolName.toLowerCase();
  const i = t.lastIndexOf('__');
  return i >= 0 ? t.slice(i + 2) : t;
}

function normalize(p: string, home: string): string {
  let v = p.trim();
  if (v === '~' || v.startsWith('~/') || v.startsWith('~\\')) v = path.join(home, v.slice(1));
  const resolved = path.resolve(v);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function collectPaths(value: unknown, out: string[], key?: string, depth = 0): void {
  if (depth > 4 || value == null) return;
  if (typeof value === 'string') {
    if (key && PATH_KEYS.has(key) && value.trim()) out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) collectPaths(v, out, key, depth + 1);
    return;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) collectPaths(v, out, k, depth + 1);
  }
}

export function shellAbsolutePaths(command: string): string[] {
  const out: string[] = [];
  for (const m of command.matchAll(ABS_PATH)) {
    const p = m[1].replace(/[.,:]+$/, '');
    if (p.length > 1 && !/^\/[a-z?]{1,2}(:.*)?$/i.test(p) && !/^\/dev\/(null|stdout|stderr)$/.test(p)) out.push(p);
  }
  return out;
}

/**
 * Decides whether a tool call stays inside the task's allowed area. Paths come from well-known argument names;
 * shell commands are scanned for absolute paths (a heuristic: relative `cd ..` chains are not followed).
 */
export function evaluateFileAccess(
  policy: FileAccessPolicy,
  toolName: string,
  toolInput: unknown,
  home: string,
): FileAccessVerdict {
  if (!policy.cwd) return { allowed: true };
  const base = toolBase(toolName);
  const input = (toolInput && typeof toolInput === 'object' ? toolInput : {}) as Record<string, unknown>;
  const cwd = normalize(policy.cwd, home);
  const roots = (policy.readOnlyRoots ?? []).map((r) => normalize(r, home));
  const writable = (policy.writableFiles ?? []).map((r) => normalize(r, home));
  const resolve = (p: string) => normalize(path.isAbsolute(p) || /^~([\\/]|$)/.test(p) ? p : path.join(policy.cwd, p), home);

  let targets: string[];
  let writes: boolean;
  if (SHELL_TOOL.test(base)) {
    const command = String(input.command ?? input.cmd ?? input.script ?? '');
    targets = shellAbsolutePaths(command);
    const wd = typeof input.cwd === 'string' ? input.cwd : typeof input.working_dir === 'string' ? input.working_dir : '';
    if (wd) targets.push(wd);
    writes = SHELL_WRITE.test(command);
  } else {
    targets = [];
    collectPaths(input, targets);
    const command = typeof input.command === 'string' ? input.command.toLowerCase() : '';
    writes = command ? !READ_ONLY_EDITOR_COMMANDS.has(command) && WRITE_TOOL.test(`${base} ${command}`) : WRITE_TOOL.test(base);
  }
  for (const raw of targets) {
    const target = resolve(raw);
    const inCwd = isInside(cwd, target) || writable.includes(target);
    const inReadOnly = roots.some((r) => isInside(r, target));
    if (writes && inReadOnly) {
      return { allowed: false, reason: `Skein file access: "${raw}" is an attached read-only folder; writing there is not allowed` };
    }
    if (writes && !inCwd) {
      return { allowed: false, reason: `Skein file access: writes are allowed only inside the task folder (${policy.cwd}); "${raw}" is outside it` };
    }
    if (!writes && !inCwd && !inReadOnly && policy.mode === 'workspace') {
      return {
        allowed: false,
        reason: `Skein file access is "Workspace only": "${raw}" is outside the task folder. Switch the task to "All files" to read it`,
      };
    }
  }
  return { allowed: true };
}
