/**
 * S24 tool gate. Every Goose session runs in `approve` mode, so every tool call (subagents included) reaches the
 * bridge as a permission request; this module decides it in-process, without hooks, `sh` or Git:
 * - the task's permission preset (Ask / Workspace / Full) and per-tool policy;
 * - a destructive-action gate that applies in every preset (rm -rf, git reset --hard, Remove-Item -Recurse,
 *   curl|iex, launching an interpreter on a script file, computer-use launch_app, writes outside the folder).
 * Pure functions only: the bridge supplies the file access verdict and the session allowlist.
 */
import { decidePlanModeTool, baseToolName, isReadOnlyShellCommand } from './planMode';

export type PermissionPreset = 'askEveryTime' | 'autoApprove' | 'fullAccess';
export type ToolPolicy = 'default' | 'allow' | 'ask' | 'deny';

export type GateRiskKind = 'destructive' | 'script' | 'remote-exec' | 'launch-app';

export interface GateRisk {
  kind: GateRiskKind;
  /** Short human label key suffix (i18n: `approval.risk.<kind>`). */
  detail: string;
}

export interface GateInput {
  preset: PermissionPreset;
  toolName: string;
  input: unknown;
  /** Policy the user set for this tool (Settings → Permissions), keyed by bare tool name. */
  toolPolicy?: ToolPolicy;
  /** Bare tool names the user allowed for this session ("Allow for session"); risky calls still ask. */
  sessionAllowed?: boolean;
  /** File access verdict for this call (null: no policy / allowed). */
  fileAccessDenied?: string | null;
}

export type GateDecision =
  | { action: 'allow'; reason: string; risks: GateRisk[] }
  | { action: 'ask'; reason: string; risks: GateRisk[] }
  | { action: 'reject'; reason: string; risks: GateRisk[] };

const SHELL_TOOL = /^(shell|bash|powershell|exec|run_command|terminal|cmd)$/;

function commandOf(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input && typeof input === 'object') {
    const o = input as Record<string, unknown>;
    for (const k of ['command', 'cmd', 'script', 'commandLine']) if (typeof o[k] === 'string') return o[k] as string;
  }
  return '';
}

const DESTRUCTIVE: Array<{ re: RegExp; detail: string }> = [
  { re: /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r|-r\s+-f|-f\s+-r|--recursive\b[^\n]*--force|--force\b[^\n]*--recursive)/i, detail: 'rm -rf' },
  { re: /\brm\s+-[a-z]*r/i, detail: 'rm -r' },
  { re: /\bgit\s+reset\s+[^\n;&|]*--hard\b/i, detail: 'git reset --hard' },
  { re: /\bgit\s+clean\s+[^\n;&|]*-[a-z]*f/i, detail: 'git clean -f' },
  { re: /\bgit\s+push\s+[^\n;&|]*(--force\b|-f\b)/i, detail: 'git push --force' },
  { re: /\bgit\s+checkout\s+(--\s+)?\.(\s|$)/i, detail: 'git checkout .' },
  { re: /\b(remove-item|ri|rm|del|rd|rmdir)\b[^\n;|]*\s-(r|recurse)\b/i, detail: 'Remove-Item -Recurse' },
  { re: /\b(rd|rmdir)\s+\/s\b/i, detail: 'rmdir /s' },
  { re: /\bdel\s+(\/[a-z]\s+)*\/[sq]\b/i, detail: 'del /s' },
  { re: /\bformat(-volume)?\s+[a-z]:/i, detail: 'format' },
  { re: /\b(mkfs|dd\s+if=|diskpart|shred)\b/i, detail: 'disk' },
  { re: /\bclear-recyclebin\b/i, detail: 'Clear-RecycleBin' },
  { re: /\bStop-Computer\b|\bRestart-Computer\b|\bshutdown(\.exe)?\s+[/-]/i, detail: 'shutdown' },
  { re: /\breg(\.exe)?\s+delete\b|\bRemove-ItemProperty\b/i, detail: 'registry' },
];

const REMOTE_EXEC: RegExp[] = [
  /\b(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b[^\n;]*\|\s*(iex|invoke-expression|sh|bash|pwsh|powershell|python3?|node)\b/i,
  /\b(iex|invoke-expression)\b\s*\(?\s*(\(|\$\()?\s*(new-object\s+net\.webclient|iwr|irm|invoke-webrequest|invoke-restmethod)/i,
  /\b(bash|sh)\s+<\s*\(\s*(curl|wget)\b/i,
];

const INTERPRETERS = ['powershell', 'pwsh', 'node', 'python', 'python3', 'py', 'bash', 'sh', 'cmd', 'wscript', 'cscript', 'ruby', 'perl', 'deno', 'bun', 'tsx', 'ts-node', 'npx'];
const SCRIPT_EXT = /\.(ps1|psm1|bat|cmd|vbs|js|mjs|cjs|ts|py|sh|rb|pl)$/i;
// Options that take a value: the value is not the script (`powershell -ExecutionPolicy Bypass -File run.ps1`).
const VALUE_FLAGS: Record<string, RegExp> = {
  powershell: /^-(executionpolicy|ep|ex|windowstyle|w|version|v|inputformat|if|outputformat|of|configurationname|workingdirectory|wd|psconsolefile|settingsfile|custompipename)$/i,
  pwsh: /^-(executionpolicy|ep|ex|windowstyle|w|version|v|inputformat|if|outputformat|of|configurationname|workingdirectory|wd|settingsfile|custompipename)$/i,
  node: /^(-r|--require|--import|--loader|--experimental-loader|--env-file|--conditions|-C|--max-old-space-size)$/,
  python: /^(-W|-X)$/,
  python3: /^(-W|-X)$/,
  py: /^(-W|-X)$/,
};

function stripQuotes(w: string): string {
  return w.replace(/^["']|["']$/g, '');
}

/**
 * Script files a command runs through an interpreter (`powershell -File run.ps1`, `node a.js`, `.\b.ps1`, `& ./c.ps1`).
 * Their effects are opaque to the file access analyzer, so they count as an unknown write.
 */
export function detectScriptLaunch(command: string, depth = 0): string[] {
  const out: string[] = [];
  for (const segRaw of command.split(/\|\||&&|[|;\n]/)) {
    const seg = segRaw.trim().replace(/^&\s*/, '').replace(/^(call|start(\s+\/[a-z]+)*)\s+/i, '');
    if (!seg) continue;
    const words = seg.match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
    if (words.length === 0) continue;
    const first = stripQuotes(words[0] ?? '');
    const prog = first.replace(/^.*[\\/]/, '').toLowerCase().replace(/\.exe$/, '');
    if (SCRIPT_EXT.test(first) && /[\\/]/.test(first)) {
      out.push(first);
      continue;
    }
    if (SCRIPT_EXT.test(first) && /\.(ps1|bat|cmd|vbs)$/i.test(first)) {
      out.push(first);
      continue;
    }
    if (INTERPRETERS.indexOf(prog) < 0) continue;
    const args = words.slice(1).map(stripQuotes);
    if (prog === 'npx') continue;
    for (let i = 0; i < args.length; i += 1) {
      const a = args[i];
      const low = a.toLowerCase();
      if (/^-(file|f)$/i.test(a) && (prog === 'powershell' || prog === 'pwsh') && args[i + 1]) {
        out.push(args[i + 1]);
        break;
      }
      if (/^(-c|-command|\/c|\/k)$/i.test(low) && depth < 3) {
        for (const s of detectScriptLaunch(args.slice(i + 1).join(' '), depth + 1)) out.push(s);
        break;
      }
      if (/^(-e|--eval|-p|--print|-encodedcommand|-enc)$/i.test(low)) break;
      if (/^-(file|f):/i.test(a) && (prog === 'powershell' || prog === 'pwsh')) {
        out.push(stripQuotes(a.replace(/^-(file|f):/i, '')));
        break;
      }
      if (VALUE_FLAGS[prog]?.test(a)) {
        i += 1;
        continue;
      }
      if (/^-/.test(a)) continue;
      if (SCRIPT_EXT.test(a)) out.push(a);
      break;
    }
  }
  return out;
}

/**
 * Key of a per-tool policy. The UI shows goose's tools under display names (shell → Bash, tree → Glob), so a rule
 * written as `Bash`, `shell` or `developer__shell` is the same rule.
 */
export function toolPolicyKey(toolName: string): string {
  const base = baseToolName(toolName);
  if (SHELL_TOOL.test(base)) return 'shell';
  if (base === 'glob') return 'tree';
  return base;
}

/** Risks of one tool call that need an explicit confirmation whatever the preset. */
export function classifyRisks(toolName: string, input: unknown): GateRisk[] {
  const base = baseToolName(toolName);
  const risks: GateRisk[] = [];
  if (SHELL_TOOL.test(base)) {
    const cmd = commandOf(input);
    for (const d of DESTRUCTIVE) {
      if (d.re.test(cmd)) {
        risks.push({ kind: 'destructive', detail: d.detail });
        break;
      }
    }
    if (REMOTE_EXEC.some((re) => re.test(cmd))) risks.push({ kind: 'remote-exec', detail: 'curl | iex' });
    const scripts = detectScriptLaunch(cmd);
    if (scripts.length > 0) risks.push({ kind: 'script', detail: scripts.join(', ') });
  }
  if (base === 'launch_app') {
    const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    risks.push({ kind: 'launch-app', detail: String(o.app ?? o.path ?? o.name ?? o.command ?? '') });
  }
  if (/^(delete|remove|rm|unlink)(_file|_files|_directory|_dir)?$/.test(base)) {
    risks.push({ kind: 'destructive', detail: base });
  }
  return risks;
}

function isReadOnlyTool(toolName: string, input: unknown): boolean {
  const base = baseToolName(toolName);
  if (SHELL_TOOL.test(base)) return isReadOnlyShellCommand(commandOf(input));
  return decidePlanModeTool(toolName, input).allow;
}

/**
 * One permission request. Order: file access refusal → explicit deny policy → risky (always ask) →
 * explicit allow/ask policy → session allowance → preset.
 */
export function decideToolGate(g: GateInput): GateDecision {
  const risks = classifyRisks(g.toolName, g.input);
  if (g.fileAccessDenied) return { action: 'reject', reason: g.fileAccessDenied, risks };
  if (g.toolPolicy === 'deny') return { action: 'reject', reason: 'blocked by the per-tool policy', risks };
  if (risks.length > 0) return { action: 'ask', reason: 'risky action needs confirmation', risks };
  if (g.toolPolicy === 'allow') return { action: 'allow', reason: 'allowed by the per-tool policy', risks };
  if (g.toolPolicy === 'ask') return { action: 'ask', reason: 'the per-tool policy asks', risks };
  if (g.sessionAllowed) return { action: 'allow', reason: 'allowed for this session', risks };
  if (g.preset === 'fullAccess') return { action: 'allow', reason: 'full access preset', risks };
  if (g.preset === 'autoApprove' && isReadOnlyTool(g.toolName, g.input)) {
    return { action: 'allow', reason: 'read-only tool (workspace preset)', risks };
  }
  return { action: 'ask', reason: 'the preset asks before tools run', risks };
}

/** Goose session mode for a preset: always `approve`, the bridge answers every request (S24 in-process gate). */
export const GATED_GOOSE_MODE = 'approve' as const;
