import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { gitShellDir } from '../gitShellDir';
import {
  GOOSE_HOOK_EVENTS,
  USER_HOOK_EVENTS,
  SKEIN_HOOKS_PLUGIN_NAME,
  type HookBlockRule,
  type HookPluginInfo,
  type HookRunRecord,
  type HooksSnapshot,
  type HookTurn,
} from '../shared/hooks';
import { writeUtf8NoBom } from './providerConfig';
import { evaluateFileAccess, FILE_ACCESS_EVALUATOR_SOURCE, type FileAccessPolicy } from '../shared/fileAccess';
import { listenOnLoopback } from '../loopbackListen';
import { appendPerfTelemetry, turnElapsedMono } from './perfTelemetry';

export const SKEIN_HOOKS_PLUGIN = SKEIN_HOOKS_PLUGIN_NAME;
export const SKEIN_HOOK_NAME = 'skein-logger';
const SCRIPT_NAME = 'skein-hook.cjs';
const CONFIG_NAME = 'skein-hooks.config.json';
const FILE_ACCESS_NAME = 'file-access.json';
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
  if (event === 'PreToolUse' && cfg.fileAccessFile && typeof payload.session_id === 'string') {
    let fa = null;
    try { fa = JSON.parse(fs.readFileSync(cfg.fileAccessFile, 'utf8')); } catch (e) {}
    const policy = fa && fa.sessions && Object.prototype.hasOwnProperty.call(fa.sessions, payload.session_id) ? fa.sessions[payload.session_id] : null;
    if (policy) {
      let verdict = { allowed: true };
      try { verdict = skeinFileAccess().evaluateFileAccess(policy, String(payload.tool_name || ''), payload.tool_input, fa.home || require('os').homedir()); } catch (e) {}
      if (!verdict.allowed) {
        if (cfg.enabled !== false) {
          const line = { id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8), ts: new Date().toISOString(), plugin: 'skein-hooks', hook: 'file-access', event: 'PreToolUse', sessionId: payload.session_id || undefined, toolName: payload.tool_name || undefined, toolCallId: payload.tool_call_id || undefined, status: 'blocked', reason: verdict.reason, durationMs: Math.max(1, Math.round(performance.now())) };
          try { fs.mkdirSync(path.dirname(cfg.eventsFile), { recursive: true }); fs.appendFileSync(cfg.eventsFile, JSON.stringify(line) + '\n', 'utf8'); } catch (e) {}
        }
        process.stdout.write(JSON.stringify({ decision: 'block', reason: verdict.reason }));
        return;
      }
    }
  }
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
      const readShell = /^\s*(ls|dir|cat|type|pwd|rg|grep|tree|git\s+(status|log|diff|show|ls-files)|get-childitem|get-content|select-string|get-location)\b[^>;&|\x60$\n\r]*$/i.test(cmd);
      const mutating = /(write|edit|create|delete|remove|rename|move|patch|replace|insert|update|upsert|append|save|apply|install|commit|push|kill|launch|click|type_text|press|reindex|remember|forget|clear)/.test(base);
      if ((isShell && !readShell) || (!isShell && mutating)) {
        status = 'blocked';
        reason = 'Skein plan mode: changes are blocked until the user approves the plan';
      }
    }
  }
  if (cfg.enabled === false) { process.stdout.write(JSON.stringify(status === 'blocked' ? { decision: 'block', reason } : { decision: 'allow' })); return; }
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
function skeinFileAccess() { return (__SKEIN_FILE_ACCESS__)(path, fs); }
`.replace('__SKEIN_FILE_ACCESS__', () => FILE_ACCESS_EVALUATOR_SOURCE);

function toShellPath(p: string): string {
  return p.replace(/\\/g, '/');
}

/** Node runtime for the fallback script (one process per event). */
export interface NodeHookRuntime {
  node: string;
  electronAsNode: boolean;
}

/** Long-lived handler in the main process; each event is a `curl` POST to it over loopback. */
export interface HttpHookRuntime {
  kind: 'http';
  curl: string;
  port: number;
  token: string;
}

export type HookRuntime = NodeHookRuntime | HttpHookRuntime;

function isHttpRuntime(r: HookRuntime): r is HttpHookRuntime {
  return (r as HttpHookRuntime).kind === 'http';
}

export function buildHookCommand(runtime: HookRuntime, event: string): string {
  if (isHttpRuntime(runtime)) {
    // `Expect:` off: curl would otherwise wait for 100-continue on bodies over 1 KB.
    return `"${toShellPath(runtime.curl)}" -s -S --max-time 14 -H "Authorization: Bearer ${runtime.token}" -H "Content-Type: application/json" -H "Expect:" --data-binary @- "http://127.0.0.1:${runtime.port}/hook/${event}"`;
  }
  const prefix = runtime.electronAsNode ? 'ELECTRON_RUN_AS_NODE=1 ' : '';
  return `${prefix}"${toShellPath(runtime.node)}" "\${PLUGIN_ROOT}/${SCRIPT_NAME}" ${event}`;
}

/** Below curl's --max-time 14 and Goose's 15 s hook timeout, after which the tool would run unchecked. */
const TOOL_HOLD_LIMIT_MS = 12_000;
export const TOOL_HOLD_REASON = 'Skein is still saving the workspace checkpoint for this turn. Nothing was changed. Call the same tool again.';

/** Goose plugin hook entries per event, as they go into hooks.json. */
export type HookJsonEntries = Record<string, { matcher: string; hooks: { type: 'command'; command: string; timeout: number }[] }[]>;

export function buildHooksJson(runtime: HookRuntime | null, enabled: boolean, userEntries: HookJsonEntries = {}): string {
  const hooks: Record<string, unknown[]> = {};
  if (enabled && runtime) {
    for (const ev of GOOSE_HOOK_EVENTS) {
      hooks[ev] = [{ matcher: '.*', hooks: [{ type: 'command', command: buildHookCommand(runtime, ev), timeout: 15 }] }];
    }
  } else if (runtime) {
    // Logger off: PreToolUse still runs so file access (S18-E) and the plan lock (S24-L) keep being enforced.
    hooks.PreToolUse = [{ matcher: '.*', hooks: [{ type: 'command', command: buildHookCommand(runtime, 'PreToolUse'), timeout: 15 }] }];
  }
  // User hooks from Settings → Hooks run after Skein's own entry, whether the logger is on or off.
  for (const [ev, entries] of Object.entries(userEntries)) {
    if (entries.length > 0) hooks[ev] = [...(hooks[ev] ?? []), ...entries];
  }
  return `${JSON.stringify({ hooks }, null, 2)}\n`;
}

export interface HookEvalConfig {
  enabled: boolean;
  rulesFile: string;
  planLockFile: string;
}

export type HookDecision = { decision: 'allow' } | { decision: 'block'; reason: string };

function readJsonFile(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

/**
 * The same decision and journal lines as SKEIN_HOOK_SCRIPT, for the long-lived handler. Kept line-for-line
 * with the script (the unit test runs both on the same inputs); `durationMs` is the handler's own time.
 */
export function evaluateHookEvent(
  payloadIn: unknown,
  eventArg: string,
  cfg: HookEvalConfig,
  elapsedMs: () => number,
): { decision: HookDecision; lines: HookRunRecord[] } {
  const payload = (payloadIn && typeof payloadIn === 'object' ? payloadIn : {}) as Record<string, unknown>;
  const event = (payload.event as string) || eventArg || 'unknown';
  let status: 'ok' | 'blocked' = 'ok';
  let reason: string | undefined;
  if (event === 'PreToolUse' && cfg.planLockFile) {
    const lockJson = readJsonFile(cfg.planLockFile) as { sessionIds?: unknown } | undefined;
    const locked = Array.isArray(lockJson?.sessionIds) ? (lockJson.sessionIds as unknown[]) : [];
    if (locked.indexOf(payload.session_id) >= 0) {
      const tool = String(payload.tool_name || '').toLowerCase();
      const base = tool.slice(tool.lastIndexOf('__') + (tool.indexOf('__') >= 0 ? 2 : 0));
      const input = (payload.tool_input || {}) as Record<string, unknown>;
      const cmd = String((input && (input.command || input.cmd)) || '');
      const isShell = /^(shell|bash|powershell|exec|run_command|terminal)$/.test(base);
      const readShell = /^\s*(ls|dir|cat|type|pwd|rg|grep|tree|git\s+(status|log|diff|show|ls-files)|get-childitem|get-content|select-string|get-location)\b[^>;&|\x60$\n\r]*$/i.test(cmd);
      const mutating = /(write|edit|create|delete|remove|rename|move|patch|replace|insert|update|upsert|append|save|apply|install|commit|push|kill|launch|click|type_text|press|reindex|remember|forget|clear)/.test(base);
      if ((isShell && !readShell) || (!isShell && mutating)) {
        status = 'blocked';
        reason = 'Skein plan mode: changes are blocked until the user approves the plan';
      }
    }
  }
  // S24-L: the plan lock holds even with the logger off; only the journal and user rules stop.
  if (cfg.enabled === false) {
    return { decision: status === 'blocked' ? { decision: 'block', reason: reason ?? '' } : { decision: 'allow' }, lines: [] };
  }
  if (event === 'PreToolUse' && status !== 'blocked') {
    const rules = readJsonFile(cfg.rulesFile);
    const input = JSON.stringify(payload.tool_input == null ? '' : payload.tool_input);
    for (const r of (Array.isArray(rules) ? rules : []) as Array<Partial<HookBlockRule> | null>) {
      if (!r || r.enabled === false) continue;
      try {
        if (new RegExp(r.toolPattern || '.*', 'i').test(String(payload.tool_name || '')) && new RegExp(r.inputPattern || '.*', 'i').test(input)) {
          status = 'blocked';
          reason = r.reason || 'Blocked by a Skein hook rule';
          break;
        }
      } catch {
        // invalid user regex: the rule is skipped, as in the script
      }
    }
  }
  const str = (v: unknown) => (v ? String(v) : undefined);
  const rec: HookRunRecord = {
    id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
    ts: new Date().toISOString(),
    plugin: 'skein-hooks',
    hook: 'skein-logger',
    event,
    sessionId: str(payload.session_id),
    toolName: str(payload.tool_name),
    toolCallId: str(payload.tool_call_id),
    matcher: typeof payload.matcher_context === 'string' ? payload.matcher_context.slice(0, 200) : undefined,
    status,
    reason,
    prompt: event === 'UserPromptSubmit' && typeof payload.message === 'string' ? payload.message.slice(0, 500) : undefined,
    durationMs: 0,
  };
  const lines: HookRunRecord[] = [];
  if (event === 'PreToolUseResult' && payload.decision === 'deny' && payload.blocked_by && payload.blocked_by !== 'skein-hooks') {
    lines.push({
      id: rec.id + '-x',
      ts: rec.ts,
      plugin: String(payload.blocked_by),
      hook: 'policy',
      event: 'PreToolUse',
      sessionId: rec.sessionId,
      toolName: rec.toolName,
      toolCallId: rec.toolCallId,
      durationMs: 0,
      status: 'blocked',
      reason: str(payload.reason),
    });
  }
  rec.durationMs = Math.max(1, Math.round(elapsedMs()));
  lines.unshift(rec);
  return { decision: status === 'blocked' ? { decision: 'block', reason: reason ?? 'Blocked by a Skein hook rule' } : { decision: 'allow' }, lines };
}

/** A PreToolUse call refused by the task's file access policy; journaled only while the logger is on. */
export function fileAccessDecision(
  payloadIn: unknown,
  reason: string,
  logging: boolean,
  elapsedMs: () => number,
): { decision: HookDecision; lines: HookRunRecord[] } {
  const payload = (payloadIn && typeof payloadIn === 'object' ? payloadIn : {}) as Record<string, unknown>;
  const str = (v: unknown) => (v ? String(v) : undefined);
  const lines: HookRunRecord[] = logging
    ? [
        {
          id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
          ts: new Date().toISOString(),
          plugin: 'skein-hooks',
          hook: 'file-access',
          event: 'PreToolUse',
          sessionId: str(payload.session_id),
          toolName: str(payload.tool_name),
          toolCallId: str(payload.tool_call_id),
          status: 'blocked',
          reason,
          durationMs: Math.max(1, Math.round(elapsedMs())),
        },
      ]
    : [];
  return { decision: { decision: 'block', reason }, lines };
}

/** JSONL text exactly as the script writes it (keys in the same order, undefined dropped). */
export function hookLinesToJsonl(lines: HookRunRecord[]): string {
  return lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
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
  if (exe === 'sh' && process.platform === 'win32') {
    const dir = gitShellDir(process.env.PATH ?? '');
    if (dir) return path.join(dir, 'sh.exe');
  }
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where' : 'which', [exe], { encoding: 'utf8', windowsHide: true, timeout: 4000 });
    return out.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? null;
  } catch {
    return null;
  }
}

export interface UserHookSpec {
  command: string;
  shell?: 'powershell' | 'cmd' | 'bash' | 'pwsh';
  timeout?: number;
  enabled?: boolean;
}

export interface UserHookGroup {
  matcher?: string;
  hooks?: UserHookSpec[];
}

const USER_HOOK_EXT: Record<string, string> = { powershell: 'ps1', pwsh: 'ps1', cmd: 'cmd', bash: 'sh' };

/** One user hook as a Goose command: the script file runs in the chosen shell (no quoting of the user's text). */
export function userHookCommand(shell: string, scriptPath: string): string {
  const p = toShellPath(scriptPath);
  if (shell === 'cmd') return `cmd /d /c "${p}"`;
  if (shell === 'bash') return `bash "${p}"`;
  if (shell === 'pwsh') return `pwsh -NoProfile -NonInteractive -File "${p}"`;
  return `powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${p}"`;
}

export interface HooksHostOptions {
  /** S25 parity: Settings → Hooks (`settings.hooks`), per event. */
  userHooks?: () => Record<string, UserHookGroup[]>;
  /** GOOSE_PATH_ROOT: Goose 1.62 loads plugins from `<root>/.agents/plugins` when it is set. */
  gooseRoot?: string;
  dataDir: string;
  /** Electron binary, used as Node (ELECTRON_RUN_AS_NODE) when no `node` is on PATH. */
  electronPath?: string;
  findExecutable?: (exe: string) => string | null;
  /** Default true: once startServer() has run, hooks call the in-process handler with curl instead of node. */
  preferHttp?: boolean;
  toolHoldLimitMs?: number;
  /** S18-E: per-task file access policy, checked on PreToolUse by the long-lived handler. */
  fileAccessFor?: (sessionId: string) => FileAccessPolicy | undefined;
}

/** What the node fallback script reads: one policy per known session id (tasks and their subagents). */
export interface FileAccessFile {
  home: string;
  sessions: Record<string, FileAccessPolicy>;
}

export class HooksHost {
  private readonly pluginDir: string | null;
  private readonly hooksDir: string;
  private readonly eventsFile: string;
  private readonly rulesFile: string;
  private readonly planLockFile: string;
  private readonly fileAccessFile: string;
  private lastFileAccessJson = '';
  private planLocked = new Set<string>();
  private readonly find: (exe: string) => string | null;
  private runtimeCache: NodeHookRuntime | null | undefined;
  private shCache: string | null | undefined;
  private curlCache: string | null | undefined;
  private server: http.Server | null = null;
  private readonly toolHolds = new Map<string, Promise<void>>();
  private serverPort: number | null = null;
  private serverStart: Promise<void> | null = null;
  private readonly token = crypto.randomBytes(24).toString('hex');
  private readonly preferHttp: boolean;

  constructor(private readonly opts: HooksHostOptions) {
    this.pluginDir = opts.gooseRoot ? path.join(opts.gooseRoot, '.agents', 'plugins', SKEIN_HOOKS_PLUGIN) : null;
    this.hooksDir = path.join(opts.dataDir, 'hooks');
    this.eventsFile = path.join(this.hooksDir, 'events.jsonl');
    this.rulesFile = path.join(this.hooksDir, 'rules.json');
    this.planLockFile = path.join(this.hooksDir, 'plan-lock.json');
    this.fileAccessFile = path.join(this.hooksDir, FILE_ACCESS_NAME);
    this.find = opts.findExecutable ?? findOnPath;
    this.preferHttp = opts.preferHttp !== false;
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

  /**
   * Policies for the node fallback script, which cannot ask the app (S19-A). Written only when they change;
   * the HTTP handler does not need the file but keeping it current lets either runtime take over.
   */
  public syncFileAccess(sessions: Record<string, FileAccessPolicy>): void {
    if (!this.opts.fileAccessFor) return;
    const json = `${JSON.stringify({ home: os.homedir(), sessions } satisfies FileAccessFile, null, 2)}\n`;
    if (json === this.lastFileAccessJson) return;
    try {
      fs.mkdirSync(this.hooksDir, { recursive: true });
      writeUtf8NoBom(this.fileAccessFile, json);
      this.lastFileAccessJson = json;
    } catch {
      // The HTTP handler still enforces; the next change retries.
    }
  }

  public getFileAccessFile(): string {
    return this.fileAccessFile;
  }

  public getEventsFile(): string {
    return this.eventsFile;
  }

  private curl(): string | null {
    if (this.curlCache !== undefined) return this.curlCache;
    const sys = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'curl.exe') : null;
    this.curlCache = sys && fs.existsSync(sys) ? sys : this.find('curl');
    return this.curlCache;
  }

  /** What hooks.json runs: the long-lived handler via curl when it is up, else the node script per event. */
  public hookRuntime(): HookRuntime | null {
    const curl = this.preferHttp && this.serverPort !== null ? this.curl() : null;
    if (curl && this.serverPort !== null) return { kind: 'http', curl, port: this.serverPort, token: this.token };
    return this.runtime();
  }

  public handlerMode(): 'http' | 'node' | 'none' {
    const r = this.hookRuntime();
    return !r ? 'none' : isHttpRuntime(r) ? 'http' : 'node';
  }

  private runtime(): NodeHookRuntime | null {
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
    if (!this.hookRuntime()) return 'No Node runtime for the hook script (node not on PATH and Electron binary not found).';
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
    const runtime = this.hookRuntime();
    fs.mkdirSync(path.join(this.pluginDir, '.plugin'), { recursive: true });
    fs.mkdirSync(path.join(this.pluginDir, 'hooks'), { recursive: true });
    fs.mkdirSync(this.hooksDir, { recursive: true });
    writeUtf8NoBom(
      path.join(this.pluginDir, '.plugin', 'plugin.json'),
      `${JSON.stringify({ name: SKEIN_HOOKS_PLUGIN, version: '1.0.0', description: 'Skein hook logger: records every Goose hook event for the Hooks panel and applies block rules.' }, null, 2)}\n`,
    );
    writeUtf8NoBom(path.join(this.pluginDir, SCRIPT_NAME), SKEIN_HOOK_SCRIPT);
    this.writeConfig(enabled);
    writeUtf8NoBom(path.join(this.pluginDir, 'hooks', 'hooks.json'), buildHooksJson(runtime, enabled, this.userHookEntries()));
    if (!fs.existsSync(this.rulesFile)) writeUtf8NoBom(this.rulesFile, '[]\n');
    return runtime ? { installed: true } : { installed: false, reason: this.unavailableReason() };
  }

  private writeConfig(enabled: boolean): void {
    if (!this.pluginDir) return;
    writeUtf8NoBom(
      path.join(this.pluginDir, CONFIG_NAME),
      `${JSON.stringify(
        {
          enabled,
          eventsFile: this.eventsFile,
          rulesFile: this.rulesFile,
          planLockFile: this.planLockFile,
          ...(this.opts.fileAccessFor ? { fileAccessFile: this.fileAccessFile } : {}),
        },
        null,
        2,
      )}\n`,
    );
  }

  /** Off: the script answers allow without logging at once; hooks.json is emptied for sessions created later. */
  public setEnabled(name: string, enabled: boolean): boolean {
    if (name !== SKEIN_HOOKS_PLUGIN || !this.pluginDir) return false;
    this.writeConfig(enabled);
    writeUtf8NoBom(path.join(this.pluginDir, 'hooks', 'hooks.json'), buildHooksJson(this.hookRuntime(), enabled, this.userHookEntries()));
    return true;
  }

  /** Settings → Hooks changed: rewrite the scripts and hooks.json; Goose reads them for sessions created later. */
  public refreshUserHooks(): void {
    if (!this.pluginDir) return;
    writeUtf8NoBom(path.join(this.pluginDir, 'hooks', 'hooks.json'), buildHooksJson(this.hookRuntime(), this.readConfig().enabled, this.userHookEntries()));
  }

  /** Writes one script per enabled user hook under `<dataDir>/hooks/user` and returns the hooks.json entries. */
  private userHookEntries(): HookJsonEntries {
    const groups = this.opts.userHooks?.() ?? {};
    const dir = path.join(this.hooksDir, 'user');
    fs.rmSync(dir, { recursive: true, force: true });
    const out: HookJsonEntries = {};
    for (const ev of USER_HOOK_EVENTS) {
      (groups[ev] ?? []).forEach((group, gi) => {
        const hooks = (group.hooks ?? [])
          .map((h, hi) => ({ h, hi }))
          .filter(({ h }) => h.enabled !== false && typeof h.command === 'string' && h.command.trim() !== '')
          .map(({ h, hi }) => {
            const shell = h.shell ?? 'powershell';
            const file = path.join(dir, `${ev}-${gi}-${hi}.${USER_HOOK_EXT[shell] ?? 'ps1'}`);
            fs.mkdirSync(dir, { recursive: true });
            writeUtf8NoBom(file, shell === 'cmd' ? `@echo off\r\n${h.command}\r\n` : `${h.command}\n`);
            return { type: 'command' as const, command: userHookCommand(shell, file), timeout: Math.max(1, Math.min(600, h.timeout ?? 10)) };
          });
        if (hooks.length > 0) (out[ev] ??= []).push({ matcher: group.matcher?.trim() || '.*', hooks });
      });
    }
    return out;
  }

  /**
   * Starts the one long-lived hook handler (loopback HTTP, bearer token) and points hooks.json at it.
   * Must finish before Goose creates or loads a session: hooks.json carries this run's port.
   */
  public startServer(): Promise<void> {
    if (this.serverStart) return this.serverStart;
    if (!this.pluginDir || !this.preferHttp || !this.curl()) return Promise.resolve();
    this.serverStart = new Promise<void>((resolve) => {
      const server = http.createServer((req, res) => this.handleHookRequest(req, res));
      server.on('error', (err) => {
        if (this.serverPort === null) {
          console.warn('[hooks] long-lived handler failed to start, staying on the node script:', err);
          resolve();
        }
      });
      listenOnLoopback(server, () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          this.server = server;
          this.serverPort = addr.port;
          try {
            this.install();
          } catch (err) {
            console.warn('[hooks] failed to point skein-hooks at the handler:', err);
          }
        }
        resolve();
      });
    });
    return this.serverStart;
  }

  public async close(): Promise<void> {
    const srv = this.server;
    this.server = null;
    this.serverPort = null;
    this.serverStart = null;
    if (!srv) return;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }

  /**
   * Keeps every tool of the session waiting until `until` settles. False when hooks do not run or only the
   * per-event node script does: neither can wait on the app, so the caller has to.
   */
  public holdTools(sessionId: string, until: Promise<unknown>): boolean {
    if (this.handlerMode() !== 'http' || this.unavailableReason()) return false;
    const settled = until.then(
      () => undefined,
      () => undefined,
    );
    this.toolHolds.set(sessionId, settled);
    void settled.then(() => {
      if (this.toolHolds.get(sessionId) === settled) this.toolHolds.delete(sessionId);
    });
    return true;
  }

  /** False when the hold outlived the time Goose gives a hook; letting the tool through would be a race. */
  private async waitForHold(payload: unknown, event: string): Promise<boolean> {
    if (event !== 'PreToolUse' || !payload || typeof payload !== 'object') return true;
    const sessionId = (payload as Record<string, unknown>).session_id;
    const hold = typeof sessionId === 'string' ? this.toolHolds.get(sessionId) : undefined;
    if (!hold) return true;
    let timer: NodeJS.Timeout | undefined;
    const expired = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), this.opts.toolHoldLimitMs ?? TOOL_HOLD_LIMIT_MS);
    });
    const released = await Promise.race([hold.then(() => true as const), expired]);
    clearTimeout(timer);
    return released;
  }

  private handleHookRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    const started = performance.now();
    const m = /^\/hook\/([A-Za-z]+)$/.exec(req.url ?? '');
    if (req.method !== 'POST' || !m) {
      res.writeHead(404).end();
      return;
    }
    if (req.headers.authorization !== `Bearer ${this.token}`) {
      res.writeHead(401).end();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size <= 32 * 1024 * 1024) chunks.push(c);
    });
    req.on('end', async () => {
      let payload: unknown = {};
      try {
        payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      } catch {
        // same as the script: an unreadable payload is treated as {}
      }
      const finishTelemetry = (held: boolean) => {
        if (!process.env.SKEIN_PERF_TELEMETRY_FILE) return;
        const sid = payload && typeof payload === 'object' && typeof (payload as { session_id?: unknown }).session_id === 'string'
          ? (payload as { session_id: string }).session_id
          : '';
        appendPerfTelemetry({
          kind: 'hook_http_done',
          sessionId: sid,
          eventName: m[1],
          held,
          handlerMs: Math.round((performance.now() - started) * 100) / 100,
          ...(sid && turnElapsedMono(sid) !== null ? { turnElapsedMs: turnElapsedMono(sid) } : {}),
        });
      };
      if (!(await this.waitForHold(payload, m[1]))) {
        finishTelemetry(true);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ decision: 'block', reason: TOOL_HOLD_REASON }));
        return;
      }
      const cfg = { enabled: this.readConfig().enabled, rulesFile: this.rulesFile, planLockFile: this.planLockFile };
      const access = this.checkFileAccess(payload, m[1]);
      const { decision, lines } = access
        ? fileAccessDecision(payload, access, cfg.enabled, () => performance.now() - started)
        : evaluateHookEvent(payload, m[1], cfg, () => performance.now() - started);
      if (lines.length) {
        try {
          fs.mkdirSync(this.hooksDir, { recursive: true });
          fs.appendFileSync(this.eventsFile, hookLinesToJsonl(lines), 'utf8');
        } catch {
          // the journal is best effort, as in the script
        }
      }
      finishTelemetry(false);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(decision));
    });
  }

  private checkFileAccess(payloadIn: unknown, eventArg: string): string | null {
    if (!this.opts.fileAccessFor) return null;
    const payload = (payloadIn && typeof payloadIn === 'object' ? payloadIn : {}) as Record<string, unknown>;
    if (((payload.event as string) || eventArg) !== 'PreToolUse' || typeof payload.session_id !== 'string') return null;
    const policy = this.opts.fileAccessFor(payload.session_id);
    if (!policy) return null;
    const verdict = evaluateFileAccess(policy, String(payload.tool_name ?? ''), payload.tool_input, os.homedir());
    return verdict.allowed ? null : verdict.reason;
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
    const runtime = this.hookRuntime();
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
