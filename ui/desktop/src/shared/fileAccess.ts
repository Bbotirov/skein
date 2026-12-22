import nodeFs from 'node:fs';
import nodePath from 'node:path';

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

/** One path a shell command touches, as the analyzer resolved it. */
export interface ShellTarget {
  /** As written in the command (after variable expansion). */
  raw: string;
  /** Absolute path, resolved against the directory the command is in at that point. */
  resolved: string;
  write: boolean;
}

export interface ShellAnalysis {
  targets: ShellTarget[];
  /** Absolute paths the parser saw as tokens (the raw-text fallback skips these). */
  seen: string[];
}

export interface FileAccessEvaluator {
  evaluateFileAccess(policy: FileAccessPolicy, toolName: string, toolInput: unknown, home: string): FileAccessVerdict;
  analyzeShellCommand(command: string, startDir: string | null, home: string, env?: Record<string, string | undefined>): ShellAnalysis;
  shellAbsolutePaths(command: string): string[];
  isInside(root: string, target: string): boolean;
}

/**
 * The whole file access check as one self-contained function: it uses nothing but its `path` argument and
 * globals, so its source text (`createFileAccessEvaluator.toString()`) is also what the node fallback hook
 * script runs (S19-A). The HTTP handler and the script therefore decide every call the same way.
 * Keep it free of imports, module-level constants, classes and object spread.
 */
/** The only fs function the evaluator needs: resolving symlinks and junctions (S24-L). */
export interface RealpathFs {
  realpathSync: { native: (p: string) => string };
}

export function createFileAccessEvaluator(path: typeof nodePath, fsIn?: RealpathFs | null): FileAccessEvaluator {
  const PATH_KEYS = [
    'path', 'paths', 'file', 'files', 'file_path', 'filepath', 'filePath', 'target', 'target_file', 'source',
    'destination', 'dest', 'dir', 'directory', 'root', 'cwd', 'working_dir', 'workdir', 'old_path', 'new_path',
  ];
  const WRITE_TOOL = /(write|edit|create|delete|remove|rename|move|patch|replace|insert|append|save|apply|mkdir|copy|upload)/;
  const READ_ONLY_EDITOR_COMMANDS = ['view', 'read', 'list'];
  const SHELL_TOOL = /^(shell|bash|powershell|exec|run_command|terminal|cmd)$/;
  /** Commands that change files; if one appears anywhere, unparsed absolute paths count as write targets. */
  const SHELL_WRITE =
    /(>|\b(set-content|add-content|out-file|new-item|remove-item|copy-item|move-item|rename-item|clear-content|rm|rmdir|del|erase|cp|copy|mv|move|ren|mkdir|md|touch|tee|truncate|chmod|chown|ln|sed\s+-i|xcopy|robocopy)\b)/i;
  const ABS_PATH = /(?:^|[\s"'=(,;|&<>])((?:[A-Za-z]:[\\/]|\\\\|~[\\/]|\/(?!\/))[^\s"'|&;<>()]*)/g;
  /** First word of a segment that writes every path argument it gets. */
  const WRITE_CMDS = [
    'set-content', 'add-content', 'ac', 'out-file', 'new-item', 'ni', 'remove-item', 'ri', 'rm', 'rmdir', 'rd',
    'del', 'erase', 'move-item', 'mi', 'move', 'mv', 'rename-item', 'rni', 'ren', 'rename', 'clear-content', 'clc',
    'mkdir', 'md', 'touch', 'tee', 'tee-object', 'truncate', 'chmod', 'chown', 'ln', 'unlink', 'shred',
    'export-csv', 'export-clixml', 'set-item',
  ];
  /** Copy-like commands: only the destination is written, sources are read. */
  const COPY_CMDS = ['copy', 'cp', 'copy-item', 'cpi', 'xcopy', 'robocopy', 'expand-archive', 'compress-archive'];
  const CD_CMDS = ['cd', 'chdir', 'set-location', 'sl', 'pushd', 'push-location'];
  const POP_CMDS = ['popd', 'pop-location'];
  const WRAPPERS = ['cmd', 'powershell', 'pwsh', 'bash', 'sh'];
  /** PowerShell parameters whose value is never a path. */
  const VALUE_PARAMS = [
    '-value', '-encoding', '-itemtype', '-type', '-filter', '-include', '-exclude', '-inputobject', '-delimiter',
    '-stream', '-credential', '-erroraction', '-warningaction', '-pattern', '-first', '-last', '-tail', '-head',
  ];
  /** Parameters whose value is a written path. */
  const OUT_PARAMS = ['-outfile', '-destinationpath', '-destination', '-dest'];
  /** The first argument is a pattern or a program such as `/api/users` or `/^#/d`, not a file. */
  const PATTERN_CMDS = ['grep', 'egrep', 'fgrep', 'rg', 'sed', 'awk', 'gawk', 'findstr', 'select-string', 'sls'];
  /** `-ePATTERN`, `-f FILE`, `rg --files`: the first plain argument is then a file after all. */
  const PATTERN_ELSEWHERE = /^(--(regexp|expression|file)|-[a-z]*[ef][^\s]+$|-[a-z]*f$|-pattern$|-path$|-literalpath$)/i;
  const TEXT_CMDS = ['echo', 'printf', 'write-host', 'write-output'];
  const NULL_TARGETS = ['$null', 'nul', 'nul:', '/dev/null', '/dev/stdout', '/dev/stderr'];

  function isInside(root: string, target: string): boolean {
    const rel = path.relative(root, target);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  }

  /**
   * Symlinks and junctions resolved (S24-L): the real path of the target, or of its nearest existing ancestor
   * with the missing tail appended. Without fs (unit tests of the pure lexer) the lexical path is kept.
   */
  function real(p: string): string {
    if (!fsIn) return p;
    let cur = p;
    const tail: string[] = [];
    for (let i = 0; i < 64; i += 1) {
      try {
        const r = fsIn.realpathSync.native(cur);
        return tail.length ? path.join(r, ...tail.reverse()) : r;
      } catch {
        const parent = path.dirname(cur);
        if (parent === cur) return p;
        tail.push(path.basename(cur));
        cur = parent;
      }
    }
    return p;
  }

  function normalize(p: string, home: string): string {
    let v = p.trim();
    if (v === '~' || v.startsWith('~/') || v.startsWith('~\\')) v = path.join(home, v.slice(1));
    const resolved = real(path.resolve(v));
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  }

  /** Git Bash writes `C:\\dir` as `/c/dir`; Node would read that as `C:\\c\\dir`. */
  function fromMsys(p: string): string {
    return process.platform === 'win32' ? p.replace(/^\/([A-Za-z])(?=\/|$)/, '$1:/') : p;
  }

  function isAbs(p: string): boolean {
    return path.isAbsolute(p) || /^[A-Za-z]:[\\/]/.test(p) || /^~([\\/]|$)/.test(p);
  }

  function toolBase(toolName: string): string {
    const t = toolName.toLowerCase();
    const i = t.lastIndexOf('__');
    return i >= 0 ? t.slice(i + 2) : t;
  }

  function collectPaths(value: unknown, out: string[], key?: string, depth?: number): void {
    const d = depth || 0;
    if (d > 4 || value == null) return;
    if (typeof value === 'string') {
      if (key && PATH_KEYS.indexOf(key) >= 0 && value.trim()) out.push(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const v of value) collectPaths(v, out, key, d + 1);
      return;
    }
    if (typeof value === 'object') {
      const obj = value as Record<string, unknown>;
      for (const k of Object.keys(obj)) collectPaths(obj[k], out, k, d + 1);
    }
  }

  function shellAbsolutePaths(command: string): string[] {
    const out: string[] = [];
    ABS_PATH.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = ABS_PATH.exec(command)) !== null) {
      const p = m[1].replace(/[.,:]+$/, '');
      if (p.length > 1 && !/^\/[a-z?]{1,2}(:.*)?$/i.test(p) && !/^\/dev\/(null|stdout|stderr)$/.test(p)) out.push(p);
    }
    return out;
  }

  type Tok = { kind: 'word'; text: string; quoted: '' | '"' | "'"; dollar: boolean } | { kind: 'op'; text: string };

  /** Splits a command line into words, separators (`;` `&&` `||` `|` `&` newline) and redirections. */
  function lex(command: string): Tok[] {
    const toks: Tok[] = [];
    let buf = '';
    let quoted: '' | '"' | "'" = '';
    let dollar = false;
    let has = false;
    const flush = () => {
      if (has) toks.push({ kind: 'word', text: buf, quoted, dollar });
      buf = '';
      quoted = '';
      dollar = false;
      has = false;
    };
    let i = 0;
    while (i < command.length) {
      const c = command[i];
      if (c === '"' || c === "'") {
        const end = command.indexOf(c, i + 1);
        const stop = end < 0 ? command.length : end;
        const inner = command.slice(i + 1, stop);
        if (c === '"' && /\$|%[A-Za-z_]/.test(inner)) dollar = true;
        buf += inner;
        if (!quoted) quoted = c;
        has = true;
        i = stop + 1;
        continue;
      }
      if (c === '`' && i + 1 < command.length && command[i + 1] !== '\n') {
        buf += command[i + 1];
        has = true;
        i += 2;
        continue;
      }
      if (c === ' ' || c === '\t' || c === '\r') {
        flush();
        i += 1;
        continue;
      }
      if (c === '\n' || c === ';') {
        flush();
        toks.push({ kind: 'op', text: ';' });
        i += 1;
        continue;
      }
      if (c === '&' || c === '|') {
        flush();
        const two = command[i + 1] === c;
        toks.push({ kind: 'op', text: ';' });
        i += two ? 2 : 1;
        continue;
      }
      if (c === '>' || c === '<') {
        // `2>`, `*>`: the fd prefix is not a word.
        if (has && !quoted && /^[0-9*]$/.test(buf)) {
          buf = '';
          has = false;
        }
        flush();
        let j = i + 1;
        if (c === '>' && command[j] === '>') j += 1;
        if (command[j] === '&') {
          // `2>&1`, `>&2`: a descriptor copy, no file.
          j += 1;
          while (j < command.length && /[0-9-]/.test(command[j])) j += 1;
          i = j;
          continue;
        }
        toks.push({ kind: 'op', text: c === '>' ? '>' : '<' });
        i = j;
        continue;
      }
      if (c === '$' || c === '%') dollar = true;
      buf += c;
      has = true;
      i += 1;
    }
    flush();
    return toks;
  }

  /** `$env:X`, `%X%`, `${X}`, `$X`, `~`: expands what is known; anything left unexpanded makes the word unknown. */
  function expand(
    tok: { text: string; quoted: '' | '"' | "'"; dollar: boolean },
    vars: Record<string, string>,
    env: Record<string, string | undefined>,
    home: string,
  ): string | null {
    let t = tok.text;
    if (tok.quoted === "'" && !tok.dollar) return t;
    const look = (name: string): string | undefined => {
      const low = name.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(vars, low)) return vars[low];
      if (low === 'home') return home;
      for (const k of Object.keys(env)) if (k.toLowerCase() === low) return env[k];
      return undefined;
    };
    let unknown = false;
    t = t.replace(/\$env:([A-Za-z_][A-Za-z0-9_]*)|\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)|%([A-Za-z_][A-Za-z0-9_]*)%/g, (all, a, b, c, d) => {
      const v = look(a || b || c || d);
      if (v === undefined) {
        unknown = true;
        return all;
      }
      return v;
    });
    if (unknown || /\$[({]/.test(t)) return null;
    if (t === '~' || t.startsWith('~/') || t.startsWith('~\\')) t = home + t.slice(1);
    return t;
  }

  function looksLikePath(w: string): boolean {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(w)) return false;
    return isAbs(w) || /[\\/]/.test(w) || /^\.\.?$/.test(w) || w.startsWith('.');
  }

  function isFlag(w: string): boolean {
    return /^-{1,2}[A-Za-z]/.test(w) || /^\/[A-Za-z?]{1,2}(:.*)?$/.test(w) || /^\+[a-z]+$/i.test(w);
  }

  function analyzeShellCommand(
    command: string,
    startDir: string | null,
    home: string,
    envIn?: Record<string, string | undefined>,
    depthIn?: number,
  ): ShellAnalysis {
    const env = envIn || (typeof process !== 'undefined' ? process.env : {});
    const depth = depthIn || 0;
    const targets: ShellTarget[] = [];
    const seen: string[] = [];
    const vars: Record<string, string> = {};
    let dir: string | null = startDir;
    const stack: Array<string | null> = [];
    const toks = lex(command);
    const segments: Tok[][] = [[]];
    for (const t of toks) {
      if (t.kind === 'op' && t.text === ';') segments.push([]);
      else segments[segments.length - 1].push(t);
    }
    const resolveIn = (raw: string): string | null => {
      if (isAbs(raw)) return path.resolve(fromMsys(raw));
      if (dir === null) return null;
      return path.resolve(dir, raw);
    };
    const add = (raw: string, write: boolean) => {
      if (NULL_TARGETS.indexOf(raw.toLowerCase()) >= 0) return;
      const resolved = resolveIn(raw);
      if (resolved === null) return;
      targets.push({ raw, resolved, write });
      if (isAbs(raw)) seen.push(resolved);
    };
    for (const seg of segments) {
      // Words with variables expanded (null: unknown) and redirection targets pulled out.
      const words: Array<string | null> = [];
      const redirects: Array<{ op: string; target: string | null }> = [];
      for (let i = 0; i < seg.length; i += 1) {
        const t = seg[i];
        if (t.kind === 'op') {
          const next = seg[i + 1];
          if (next && next.kind === 'word') {
            redirects.push({ op: t.text, target: expand(next, vars, env, home) });
            i += 1;
          }
          continue;
        }
        words.push(expand(t, vars, env, home));
      }
      for (const r of redirects) {
        if (r.target === null) continue;
        add(r.target, r.op === '>');
      }
      if (words.length === 0) continue;
      const first = words[0];
      // Simple assignments: `$x = "C:\dir"` (PowerShell) and `X=C:/dir` (sh).
      const psAssign = seg[0] && seg[0].kind === 'word' ? /^\$([A-Za-z_][A-Za-z0-9_]*)$/.exec(seg[0].text) : null;
      if (psAssign && words[1] === '=' && words.length === 3) {
        if (words[2] !== null) vars[psAssign[1].toLowerCase()] = words[2];
        else delete vars[psAssign[1].toLowerCase()];
        continue;
      }
      const shAssign = seg.length === 1 && seg[0].kind === 'word' ? /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(seg[0].text) : null;
      if (shAssign) {
        const v = expand({ text: shAssign[2], quoted: seg[0].kind === 'word' ? seg[0].quoted : '', dollar: /\$|%/.test(shAssign[2]) }, vars, env, home);
        if (v !== null) vars[shAssign[1].toLowerCase()] = v;
        else delete vars[shAssign[1].toLowerCase()];
        continue;
      }
      if (first === null) continue;
      let name = first.toLowerCase().replace(/\.exe$/, '');
      let args = words.slice(1);
      if ((name === 'sudo' || name === 'env' || name === 'command') && args.length > 0 && args[0] !== null) {
        name = (args[0] as string).toLowerCase().replace(/\.exe$/, '');
        args = args.slice(1);
      }
      if (WRAPPERS.indexOf(name) >= 0 && depth < 3) {
        const at = args.findIndex((a) => a !== null && /^([/-]c|[/-]k|-command|-c)$/i.test(a));
        if (at >= 0) {
          const inner = args.slice(at + 1).filter((a): a is string => a !== null).join(' ');
          const sub = analyzeShellCommand(inner, dir, home, env, depth + 1);
          for (const t of sub.targets) targets.push(t);
          for (const s of sub.seen) seen.push(s);
          continue;
        }
      }
      if (CD_CMDS.indexOf(name) >= 0) {
        const positional = args.filter((a) => a === null || (!/^\/d$/i.test(a) && !/^-(path|literalpath)$/i.test(a)));
        if (name === 'pushd' || name === 'push-location') stack.push(dir);
        if (positional.length === 0) {
          // `cd` alone: home in sh and PowerShell 7, a no-op in cmd; the directory is not known any more.
          dir = null;
          continue;
        }
        const to = positional[0];
        if (to === null || to === '-') {
          dir = null;
          continue;
        }
        const resolved = resolveIn(to);
        if (resolved !== null) {
          targets.push({ raw: to, resolved, write: false });
          if (isAbs(to)) seen.push(resolved);
        }
        dir = resolved;
        continue;
      }
      if (POP_CMDS.indexOf(name) >= 0) {
        dir = stack.length > 0 ? (stack.pop() as string | null) : null;
        continue;
      }
      const isWrite = WRITE_CMDS.indexOf(name) >= 0 || (name === 'sed' && args.some((a) => a !== null && /^-i/.test(a)));
      const isCopy = COPY_CMDS.indexOf(name) >= 0;
      const positional: string[] = [];
      let outParamUsed = false;
      for (let i = 0; i < args.length; i += 1) {
        const a = args[i];
        if (a === null) continue;
        const low = a.toLowerCase();
        if (VALUE_PARAMS.indexOf(low) >= 0) {
          // A value, not a path: keep the raw-text fallback from reading it as one.
          const v = args[i + 1];
          if (typeof v === 'string' && isAbs(v)) seen.push(path.resolve(v));
          i += 1;
          continue;
        }
        if (OUT_PARAMS.indexOf(low) >= 0 || ((name === 'curl' || name === 'wget') && /^(-o|-O|--output|--output-document)$/.test(a))) {
          const v = args[i + 1];
          if (v !== null && v !== undefined) add(v, true);
          outParamUsed = true;
          i += 1;
          continue;
        }
        if (isFlag(a)) continue;
        positional.push(a);
      }
      const patternFirst = PATTERN_CMDS.indexOf(name) >= 0 && !args.some((a) => a !== null && PATTERN_ELSEWHERE.test(a));
      const texts = TEXT_CMDS.indexOf(name) >= 0 ? positional.splice(0) : patternFirst ? positional.splice(0, 1) : [];
      for (const text of texts) {
        if (!text.startsWith('/')) continue;
        const head = shellAbsolutePaths(text)[0];
        if (head) seen.push(path.resolve(fromMsys(head)));
      }
      if (isCopy) {
        // robocopy <src> <dst> [files]; the others: sources..., destination last.
        const destAt = outParamUsed ? -1 : name === 'robocopy' ? 1 : positional.length - 1;
        positional.forEach((p, idx) => {
          if (idx === destAt && positional.length > 1) add(p, true);
          else if (looksLikePath(p) || idx === destAt) add(p, false);
        });
        continue;
      }
      for (const p of positional) {
        if (isWrite) add(p, true);
        else if (looksLikePath(p)) add(p, false);
      }
    }
    return { targets, seen };
  }

  /**
   * Decides whether a tool call stays inside the task's allowed area. Paths come from well-known argument names;
   * shell commands go through `analyzeShellCommand` (command sequences, `cd`/`pushd`, simple variables), and any
   * absolute path the parser could not place keeps the older rule: it is a write target when the command writes.
   */
  function evaluateFileAccess(policy: FileAccessPolicy, toolName: string, toolInput: unknown, home: string): FileAccessVerdict {
    if (!policy.cwd) return { allowed: true };
    const base = toolBase(toolName);
    const input = (toolInput && typeof toolInput === 'object' ? toolInput : {}) as Record<string, unknown>;
    const cwd = normalize(policy.cwd, home);
    const roots = (policy.readOnlyRoots || []).map((r) => normalize(r, home));
    const writable = (policy.writableFiles || []).map((r) => normalize(r, home));
    const resolveRaw = (p: string) => normalize(isAbs(p) ? p : path.join(policy.cwd, p), home);

    const checks: Array<{ raw: string; target: string; write: boolean }> = [];
    if (SHELL_TOOL.test(base)) {
      const command = String(input.command || input.cmd || input.script || '');
      const wd = typeof input.cwd === 'string' ? input.cwd : typeof input.working_dir === 'string' ? input.working_dir : '';
      if (wd) checks.push({ raw: wd, target: resolveRaw(wd), write: false });
      const start = wd ? path.resolve(isAbs(wd) ? wd : path.join(policy.cwd, wd)) : path.resolve(policy.cwd);
      const analysis = analyzeShellCommand(command, start, home);
      for (const t of analysis.targets) checks.push({ raw: t.raw, target: normalize(t.resolved, home), write: t.write });
      const seen = analysis.seen.map((s) => normalize(s, home));
      const writes = SHELL_WRITE.test(command);
      for (const raw of shellAbsolutePaths(command)) {
        const target = resolveRaw(fromMsys(raw));
        // Seen by the parser, or the head of a seen quoted path with spaces that the regex cut short.
        if (seen.some((s) => s === target || (s.startsWith(target) && s.charAt(target.length) === ' '))) continue;
        checks.push({ raw, target, write: writes });
      }
    } else {
      const found: string[] = [];
      collectPaths(input, found);
      const command = typeof input.command === 'string' ? input.command.toLowerCase() : '';
      const writes = command
        ? READ_ONLY_EDITOR_COMMANDS.indexOf(command) < 0 && WRITE_TOOL.test(base + ' ' + command)
        : WRITE_TOOL.test(base);
      for (const raw of found) checks.push({ raw, target: resolveRaw(raw), write: writes });
    }
    for (const c of checks) {
      const inCwd = isInside(cwd, c.target) || writable.indexOf(c.target) >= 0;
      const inReadOnly = roots.some((r) => isInside(r, c.target));
      if (c.write && inReadOnly) {
        return { allowed: false, reason: 'Skein file access: "' + c.raw + '" is an attached read-only folder; writing there is not allowed' };
      }
      if (c.write && !inCwd) {
        return {
          allowed: false,
          reason: 'Skein file access: writes are allowed only inside the task folder (' + policy.cwd + '); "' + c.raw + '" is outside it',
        };
      }
      if (!c.write && !inCwd && !inReadOnly && policy.mode === 'workspace') {
        return {
          allowed: false,
          reason: 'Skein file access is "Workspace only": "' + c.raw + '" is outside the task folder. Switch the task to "All files" to read it',
        };
      }
    }
    return { allowed: true };
  }

  return {
    evaluateFileAccess,
    analyzeShellCommand: (command, startDir, home, env) => analyzeShellCommand(command, startDir, home, env, 0),
    shellAbsolutePaths,
    isInside,
  };
}

const impl = createFileAccessEvaluator(nodePath, nodeFs);

export const evaluateFileAccess = impl.evaluateFileAccess;
export const analyzeShellCommand = impl.analyzeShellCommand;
export const shellAbsolutePaths = impl.shellAbsolutePaths;
export const isInside = impl.isInside;

/** JavaScript source of the evaluator factory, for the node fallback hook script. */
export const FILE_ACCESS_EVALUATOR_SOURCE = createFileAccessEvaluator.toString();
