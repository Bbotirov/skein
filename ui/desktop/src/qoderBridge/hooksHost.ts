import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  GOOSE_HOOK_EVENTS,
  SKEIN_HOOKS_PLUGIN_NAME,
  type HookBlockRule,
  type HookPluginInfo,
  type HookRunRecord,
  type HooksSnapshot,
  type HookTurn,
} from '../shared/hooks';
import { writeUtf8NoBom } from './providerConfig';

export const SKEIN_HOOKS_PLUGIN = SKEIN_HOOKS_PLUGIN_NAME;
export const SKEIN_HOOK_NAME = 'skein-logger';
const SCRIPT_NAME = 'skein-hook.cjs';
const CONFIG_NAME = 'skein-hooks.config.json';
const RECENT_LIMIT = 200;

/**
 * Logger hook run by Goose for every event (via `sh -c` on Windows). Reads the JSON payload on stdin,
 * applies PreToolUse block rules, appends one JSONL record and answers allow/block on stdout.
 * Plain CommonJS with no dependencies so it runs on any Node ≥ 18 or Electron-as-Node.
 */
export const SKEIN_HOOK_SCRIPT = String.raw`'use strict';
const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');
const eventArg = process.argv[2] || 'unknown';
let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'skein-hooks.config.json'), 'utf8')); } catch (e) {}
let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  let payload = {};
  try { payload = JSON.parse(raw || '{}'); } catch (e) {}
  const event = payload.event || eventArg;
  if (cfg.enabled === false) { process.stdout.write(JSON.stringify({ decision: 'allow' })); return; }
  let status = 'ok';
  let reason;
  if (event === 'PreToolUse' && cfg.planLockFile) {
    let locked = [];
    try { locked = JSON.parse(fs.readFileSync(cfg.planLockFile, 'utf8')).sessionIds || []; } catch (e) {}
    if (locked.indexOf(payload.session_id) >= 0) {
      const tool = String(payload.tool_name || '').toLowerCase();
      const base = tool.slice(tool.lastIndexOf('__') + (tool.indexOf('__') >= 0 ? 2 : 0));
      const input = payload.tool_input || {};
      const cmd = String((input && (input.command || input.cmd)) || '');
      const isShell = /^(shell|bash|powershell|exec|run_command|terminal)$/.test(base);
      const readShell = /^\s*(ls|dir|cat|type|pwd|rg|grep|tree|git\s+(status|log|diff|show|ls-files)|get-childitem|get-content|select-string|get-location)\b[^>;&|\x60$]*$/i.test(cmd);
      const mutating = /(write|edit|create|delete|remove|rename|move|patch|replace|insert|update|upsert|append|save|apply|install|commit|push|kill|launch|click|type_text|press|reindex|remember|forget|clear)/.test(base);
      if ((isShell && !readShell) || (!isShell && mutating)) {
        status = 'blocked';
        reason = 'Skein plan mode: changes are blocked until the user approves the plan';
      }
    }
  }
  if (event === 'PreToolUse' && status !== 'blocked') {
    let rules = [];
    try { rules = JSON.parse(fs.readFileSync(cfg.rulesFile, 'utf8')); } catch (e) {}
    const input = JSON.stringify(payload.tool_input == null ? '' : payload.tool_input);
    for (const r of Array.isArray(rules) ? rules : []) {
      if (!r || r.enabled === false) continue;
      try {
        if (new RegExp(r.toolPattern || '.*', 'i').test(String(payload.tool_name || '')) && new RegExp(r.inputPattern || '.*', 'i').test(input)) {
          status = 'blocked';
          reason = r.reason || 'Blocked by a Skein hook rule';
          break;
        }
      } catch (e) {}
    }
  }
  const rec = {
    id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
    ts: new Date().toISOString(),
    plugin: 'skein-hooks',
    hook: 'skein-logger',
    event,
    sessionId: payload.session_id || undefined,
    toolName: payload.tool_name || undefined,
    toolCallId: payload.tool_call_id || undefined,
    matcher: typeof payload.matcher_context === 'string' ? payload.matcher_context.slice(0, 200) : undefined,
    status,
    reason,
    prompt: event === 'UserPromptSubmit' && typeof payload.message === 'string' ? payload.message.slice(0, 500) : undefined,
  };
  const lines = [];
  if (event === 'PreToolUseResult' && payload.decision === 'deny' && payload.blocked_by && payload.blocked_by !== 'skein-hooks') {
    lines.push({ id: rec.id + '-x', ts: rec.ts, plugin: String(payload.blocked_by), hook: 'policy', event: 'PreToolUse', sessionId: rec.sessionId, toolName: rec.toolName, toolCallId: rec.toolCallId, durationMs: 0, status: 'blocked', reason: payload.reason || undefined });
  }
  rec.durationMs = Math.round(performance.now());
  lines.unshift(rec);
  try {
    fs.mkdirSync(path.dirname(cfg.eventsFile), { recursive: true });
    fs.appendFileSync(cfg.eventsFile, lines.map((l) => JSON.stringify(l)).join('\n') + '\n', 'utf8');
  } catch (e) {}
  process.stdout.write(JSON.stringify(status === 'blocked' ? { decision: 'block', reason } : { decision: 'allow' }));
});
`;

function toShellPath(p: string): string {
  return p.replace(/\\/g, '/');
}

export function buildHookCommand(runtime: { node: string; electronAsNode: boolean }, event: string): string {
  const prefix = runtime.electronAsNode ? 'ELECTRON_RUN_AS_NODE=1 ' : '';
  return `${prefix}"${toShellPath(runtime.node)}" "\${PLUGIN_ROOT}/${SCRIPT_NAME}" ${event}`;
}

export function buildHooksJson(runtime: { node: string; electronAsNode: boolean } | null, enabled: boolean): string {
  const hooks: Record<string, unknown[]> = {};
  if (enabled && runtime) {
    for (const ev of GOOSE_HOOK_EVENTS) {
      hooks[ev] = [{ matcher: '.*', hooks: [{ type: 'command', command: buildHookCommand(runtime, ev), timeout: 15 }] }];
    }
  }
  return `${JSON.stringify({ hooks }, null, 2)}\n`;
}

export function parseHookEvents(text: string): HookRunRecord[] {
  const out: HookRunRecord[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line) as HookRunRecord;
      if (rec && typeof rec.event === 'string' && typeof rec.plugin === 'string') out.push(rec);
    } catch {
      // A torn line from a concurrent append; skip it.
    }
  }
  return out;
}

/** Splits one session's records into turns at each UserPromptSubmit (records before the first go to a prelude turn). */
export function groupHookTurns(records: HookRunRecord[], sessionId: string): HookTurn[] {
  const turns: HookTurn[] = [];
  let current: HookTurn | null = null;
  for (const rec of records) {
    if (rec.sessionId !== sessionId) continue;
    if (rec.event === 'UserPromptSubmit') {
      current = { prompt: rec.prompt ?? '', startedAt: rec.ts, runs: [rec] };
      turns.push(current);
    } else if (current) {
      current.runs.push(rec);
    }
  }
  return turns;
}

/** Hooks list for one plugin dir: name from `.plugin/plugin.json` (or folder), events from `hooks/hooks.json`. */
export function readPluginHooks(dir: string): { name: string; events: string[]; error?: string } {
  let name = path.basename(dir);
  for (const rel of ['.plugin/plugin.json', '.goose-plugin/plugin.json', 'plugin.json']) {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8')) as { name?: unknown };
      if (typeof m.name === 'string' && m.name.trim()) name = m.name.trim();
      break;
    } catch {
      // try next manifest location
    }
  }
  const hooksFile = path.join(dir, 'hooks', 'hooks.json');
  if (!fs.existsSync(hooksFile)) return { name, events: [], error: 'no hooks/hooks.json' };
  try {
    const json = JSON.parse(fs.readFileSync(hooksFile, 'utf8')) as { hooks?: Record<string, unknown> };
    const events = Object.entries(json.hooks ?? {})
      .filter(([, v]) => Array.isArray(v) && v.length > 0)
      .map(([k]) => k);
    return { name, events };
  } catch (err) {
    return { name, events: [], error: `hooks.json is not valid JSON: ${err instanceof Error ? err.message : String(err)}` };
  }
}

function findOnPath(exe: string): string | null {
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where' : 'which', [exe], { encoding: 'utf8', windowsHide: true, timeout: 4000 });
    return out.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? null;
  } catch {
    return null;
  }
}

export interface HooksHostOptions {
  /** GOOSE_PATH_ROOT: Goose 1.62 loads plugins from `<root>/.agents/plugins` when it is set. */
  gooseRoot?: string;
  dataDir: string;
  /** Electron binary, used as Node (ELECTRON_RUN_AS_NODE) when no `node` is on PATH. */
  electronPath?: string;
  findExecutable?: (exe: string) => string | null;
}

export class HooksHost {
  private readonly pluginDir: string | null;
  private readonly hooksDir: string;
  private readonly eventsFile: string;
  private readonly rulesFile: string;
  private readonly planLockFile: string;
  private planLocked = new Set<string>();
  private readonly find: (exe: string) => string | null;
  private runtimeCache: { node: string; electronAsNode: boolean } | null | undefined;
  private shCache: string | null | undefined;

  constructor(private readonly opts: HooksHostOptions) {
    this.pluginDir = opts.gooseRoot ? path.join(opts.gooseRoot, '.agents', 'plugins', SKEIN_HOOKS_PLUGIN) : null;
    this.hooksDir = path.join(opts.dataDir, 'hooks');
    this.eventsFile = path.join(this.hooksDir, 'events.jsonl');
    this.rulesFile = path.join(this.hooksDir, 'rules.json');
    this.planLockFile = path.join(this.hooksDir, 'plan-lock.json');
    this.find = opts.findExecutable ?? findOnPath;
  }

  /** Second plan-mode layer: the hook blocks mutating tools for these sessions even if Goose stopped asking. */
  public setPlanLock(sessionId: string, locked: boolean): void {
    if (locked) this.planLocked.add(sessionId);
    else this.planLocked.delete(sessionId);
    try {
      writeUtf8NoBom(this.planLockFile, `${JSON.stringify({ sessionIds: [...this.planLocked] })}\n`);
    } catch {
      // The approval-level lock still applies.
    }
  }

  public getEventsFile(): string {
    return this.eventsFile;
  }

  private runtime(): { node: string; electronAsNode: boolean } | null {
    if (this.runtimeCache !== undefined) return this.runtimeCache;
    const node = this.find('node');
    if (node) this.runtimeCache = { node, electronAsNode: false };
    else if (this.opts.electronPath && fs.existsSync(this.opts.electronPath)) this.runtimeCache = { node: this.opts.electronPath, electronAsNode: true };
    else this.runtimeCache = null;
    return this.runtimeCache;
  }

  private shell(): string | null {
    if (process.platform !== 'win32') return '/bin/sh';
    if (this.shCache === undefined) this.shCache = this.find('sh');
    return this.shCache;
  }

  public unavailableReason(): string | undefined {
    if (!this.pluginDir) return 'Hooks need an isolated data root (GOOSE_PATH_ROOT); Skein does not write to ~/.agents/plugins.';
    if (!this.runtime()) return 'No Node runtime for the hook script (node not on PATH and Electron binary not found).';
    if (!this.shell()) return 'Goose runs hook commands with `sh -c`; no `sh` found on PATH (install Git for Windows).';
    return undefined;
  }

  private readConfig(): { enabled: boolean } {
    if (!this.pluginDir) return { enabled: false };
    try {
      const c = JSON.parse(fs.readFileSync(path.join(this.pluginDir, CONFIG_NAME), 'utf8')) as { enabled?: unknown };
      return { enabled: c.enabled !== false };
    } catch {
      return { enabled: true };
    }
  }

  /** Writes (or refreshes) the managed plugin. Safe to call on every start. */
  public install(): { installed: boolean; reason?: string } {
    if (!this.pluginDir) return { installed: false, reason: this.unavailableReason() };
    const enabled = this.readConfig().enabled;
    const runtime = this.runtime();
    fs.mkdirSync(path.join(this.pluginDir, '.plugin'), { recursive: true });
    fs.mkdirSync(path.join(this.pluginDir, 'hooks'), { recursive: true });
    fs.mkdirSync(this.hooksDir, { recursive: true });
    writeUtf8NoBom(
      path.join(this.pluginDir, '.plugin', 'plugin.json'),
      `${JSON.stringify({ name: SKEIN_HOOKS_PLUGIN, version: '1.0.0', description: 'Skein hook logger: records every Goose hook event for the Hooks panel and applies block rules.' }, null, 2)}\n`,
    );
    writeUtf8NoBom(path.join(this.pluginDir, SCRIPT_NAME), SKEIN_HOOK_SCRIPT);
    this.writeConfig(enabled);
    writeUtf8NoBom(path.join(this.pluginDir, 'hooks', 'hooks.json'), buildHooksJson(runtime, enabled));
    if (!fs.existsSync(this.rulesFile)) writeUtf8NoBom(this.rulesFile, '[]\n');
    return runtime ? { installed: true } : { installed: false, reason: this.unavailableReason() };
  }

  private writeConfig(enabled: boolean): void {
    if (!this.pluginDir) return;
    writeUtf8NoBom(
      path.join(this.pluginDir, CONFIG_NAME),
      `${JSON.stringify({ enabled, eventsFile: this.eventsFile, rulesFile: this.rulesFile, planLockFile: this.planLockFile }, null, 2)}\n`,
    );
  }

  /** Off: the script answers allow without logging at once; hooks.json is emptied for sessions created later. */
  public setEnabled(name: string, enabled: boolean): boolean {
    if (name !== SKEIN_HOOKS_PLUGIN || !this.pluginDir) return false;
    this.writeConfig(enabled);
    writeUtf8NoBom(path.join(this.pluginDir, 'hooks', 'hooks.json'), buildHooksJson(this.runtime(), enabled));
    return true;
  }

  public readRecords(): HookRunRecord[] {
    try {
      return parseHookEvents(fs.readFileSync(this.eventsFile, 'utf8'));
    } catch {
      return [];
    }
  }

  public turnsForSession(sessionId: string): HookTurn[] {
    return groupHookTurns(this.readRecords(), sessionId);
  }

  public getRules(): HookBlockRule[] {
    try {
      const raw = JSON.parse(fs.readFileSync(this.rulesFile, 'utf8'));
      return Array.isArray(raw) ? (raw as HookBlockRule[]) : [];
    } catch {
      return [];
    }
  }

  public saveRules(rules: HookBlockRule[]): HookBlockRule[] {
    const clean = rules
      .filter((r) => r && typeof r.toolPattern === 'string' && typeof r.inputPattern === 'string')
      .map((r) => ({
        id: r.id || `rule-${Date.now().toString(36)}`,
        enabled: r.enabled !== false,
        toolPattern: r.toolPattern,
        inputPattern: r.inputPattern,
        reason: r.reason?.trim() || 'Blocked by a Skein hook rule',
      }));
    for (const r of clean) {
      new RegExp(r.toolPattern);
      new RegExp(r.inputPattern);
    }
    fs.mkdirSync(this.hooksDir, { recursive: true });
    writeUtf8NoBom(this.rulesFile, `${JSON.stringify(clean, null, 2)}\n`);
    return clean;
  }

  private listPluginDirs(root: string): string[] {
    try {
      return fs
        .readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => path.join(root, d.name));
    } catch {
      return [];
    }
  }

  public snapshot(cwd?: string): HooksSnapshot {
    const records = this.readRecords();
    const unavailable = this.unavailableReason();
    const plugins: HookPluginInfo[] = [];
    const statsFor = (name: string) => {
      const mine = records.filter((r) => r.plugin === name);
      return { runCount: mine.length, ...(mine.length ? { lastRun: mine[mine.length - 1] } : {}) };
    };
    if (this.opts.gooseRoot) {
      for (const dir of this.listPluginDirs(path.join(this.opts.gooseRoot, '.agents', 'plugins'))) {
        const info = readPluginHooks(dir);
        const isSkein = path.basename(dir) === SKEIN_HOOKS_PLUGIN;
        const enabled = isSkein ? this.readConfig().enabled : info.events.length > 0;
        const events = isSkein ? [...GOOSE_HOOK_EVENTS] : info.events;
        plugins.push({
          name: info.name,
          dir,
          scope: isSkein ? 'skein' : 'data-root',
          enabled,
          toggleable: isSkein,
          events,
          status: info.error && !isSkein ? 'invalid' : unavailable ? 'unavailable' : 'ok',
          ...(info.error && !isSkein ? { statusDetail: info.error } : unavailable ? { statusDetail: unavailable } : {}),
          ...statsFor(info.name),
        });
      }
    }
    if (cwd) {
      for (const dir of this.listPluginDirs(path.join(cwd, '.agents', 'plugins'))) {
        const info = readPluginHooks(dir);
        if (info.events.length === 0 && info.error === 'no hooks/hooks.json') continue;
        plugins.push({
          name: info.name,
          dir,
          scope: 'workspace',
          enabled: info.events.length > 0,
          toggleable: false,
          events: info.events,
          status: info.error ? 'invalid' : unavailable ? 'unavailable' : 'ok',
          ...(info.error ? { statusDetail: info.error } : unavailable ? { statusDetail: unavailable } : {}),
          ...statsFor(info.name),
        });
      }
    }
    return {
      available: !unavailable,
      ...(unavailable ? { unavailableReason: unavailable } : {}),
      plugins,
      rules: this.getRules(),
      recent: records.slice(-RECENT_LIMIT).reverse(),
      eventsFile: this.eventsFile,
    };
  }

  /** Runs the installed hook script for real with a synthetic payload, exactly like Goose does (`sh -c`). */
  public async test(): Promise<HookRunRecord> {
    const reason = this.unavailableReason();
    const runtime = this.runtime();
    const sh = this.shell();
    if (reason || !runtime || !sh || !this.pluginDir) throw new Error(reason ?? 'Hooks are unavailable');
    if (!fs.existsSync(path.join(this.pluginDir, SCRIPT_NAME))) this.install();
    if (!this.readConfig().enabled) throw new Error('skein-hooks is turned off; turn it on to test it.');
    const before = this.readRecords().length;
    const command = buildHookCommand(runtime, 'Test').replace('${PLUGIN_ROOT}', toShellPath(this.pluginDir));
    const payload = JSON.stringify({ event: 'Test', session_id: 'skein-hooks-test', matcher_context: 'Settings → Hooks → Test' });
    await new Promise<void>((resolve, reject) => {
      const child = spawn(sh, ['-c', command], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', (d) => (stderr += String(d)));
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('hook test timed out after 15 s'));
      }, 15000);
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`hook exited with code ${code}${stderr ? `: ${stderr.trim().slice(0, 300)}` : ''}`));
      });
      child.stdin.end(payload);
    });
    const after = this.readRecords();
    const rec = after.slice(before).reverse().find((r) => r.event === 'Test');
    if (!rec) throw new Error(`hook ran but wrote no record to ${this.eventsFile}`);
    return rec;
  }
}
