import fs from 'node:fs';
import path from 'node:path';
import type {
  LocalSubagentProfile,
  LocalSubagentProfileInput,
  SubagentActivity,
  SubagentActivityItem,
  SubagentStatus,
} from '../shared/subagents';
import { normalizeGooseToolName, summarizeToolInput } from './eventTranslator';

/**
 * Goose 1.62 `summon__delegate` is asynchronous: the parent's tool call completes at once with
 * "Delegated to subagent <id>" (+ `_meta.goose.subagentSessionId`) and the delegate runs as its own
 * `sub_agent` session. Its steps are NOT streamed into the parent's ACP session, so the shell reads
 * the delegate's conversation with `_goose/unstable/session/export`, and the parent's verdict
 * ("Subagent <id> completed: …" / "failed: …", injected by Goose as a user message) from the
 * parent's export.
 */

type Json = Record<string, unknown>;

const RESULT_PREVIEW_LIMIT = 4000;

function asObj(v: unknown): Json | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined;
}

function parseTimestamp(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v < 1e12 ? v * 1000 : v;
  if (typeof v === 'string' && v.trim()) {
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : undefined;
  }
  return undefined;
}

function textOfContent(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return content
    .map((c) => {
      const o = asObj(c);
      return o && o.type === 'text' && typeof o.text === 'string' ? o.text : '';
    })
    .filter(Boolean)
    .join('\n');
}

function stringifyFinal(args: unknown): string {
  const o = asObj(args);
  if (o && typeof o.summary === 'string' && Object.keys(o).length === 1) return o.summary;
  return JSON.stringify(args ?? {}, null, 2);
}

export interface ParsedSubagentSession {
  instructions?: string;
  model?: string;
  startedAt?: number;
  lastMessageAt?: number;
  items: SubagentActivityItem[];
  toolCallCount: number;
  finalOutput?: string;
  /** A tool request without a response: the run stopped (or is) inside a tool. */
  hasDanglingTool: boolean;
}

export function parseSubagentSession(exported: unknown): ParsedSubagentSession {
  const root = asObj(exported) ?? {};
  const conversation = Array.isArray(root.conversation)
    ? root.conversation
    : Array.isArray(asObj(root.conversation)?.messages)
      ? (asObj(root.conversation)?.messages as unknown[])
      : [];
  const modelConfig = asObj(root.model_config);
  const model = typeof modelConfig?.model_name === 'string' ? modelConfig.model_name : undefined;

  const items: SubagentActivityItem[] = [];
  const toolIndex = new Map<string, SubagentActivityItem>();
  let instructions: string | undefined;
  let finalOutput: string | undefined;
  let finalToolId: string | undefined;
  let lastMessageAt: number | undefined;

  conversation.forEach((raw, msgIdx) => {
    const msg = asObj(raw);
    if (!msg) return;
    const at = parseTimestamp(msg.created);
    if (at) lastMessageAt = at;
    const content = Array.isArray(msg.content) ? msg.content : [];
    if (msg.role === 'user') {
      const text = textOfContent(content);
      if (!instructions && text && !text.trimStart().startsWith('<turn-context>')) {
        instructions = text.replace(/^Subagent ID:\s*\S+\s*/i, '').trim();
      }
      for (const c of content) {
        const part = asObj(c);
        if (part?.type !== 'toolResponse' || typeof part.id !== 'string') continue;
        const target = toolIndex.get(part.id);
        if (!target) continue;
        const result = asObj(part.toolResult);
        const value = asObj(result?.value);
        const isError = result?.status !== 'success' || value?.isError === true;
        const resultText = textOfContent(value?.content) || (typeof result?.error === 'string' ? result.error : '');
        target.toolStatus = isError ? 'failed' : 'done';
        target.result = resultText.slice(0, RESULT_PREVIEW_LIMIT);
      }
      return;
    }
    if (msg.role !== 'assistant') return;
    content.forEach((c, partIdx) => {
      const part = asObj(c);
      if (!part) return;
      const id = `${msgIdx}-${partIdx}`;
      if (part.type === 'thinking' && typeof part.thinking === 'string' && part.thinking.trim()) {
        items.push({ id, kind: 'thought', text: part.thinking.trim(), at });
      } else if (part.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
        items.push({ id, kind: 'message', text: part.text.trim(), at });
      } else if (part.type === 'toolRequest') {
        const call = asObj(asObj(part.toolCall)?.value);
        const rawName = typeof call?.name === 'string' ? call.name : 'tool';
        const args = asObj(call?.arguments) ?? {};
        if (rawName === 'final_output') {
          finalOutput = stringifyFinal(call?.arguments);
          finalToolId = typeof part.id === 'string' ? part.id : undefined;
          return;
        }
        const toolName = normalizeGooseToolName(rawName);
        const item: SubagentActivityItem = {
          id,
          kind: 'tool',
          toolName,
          rawToolName: rawName,
          summary: summarizeToolInput(toolName, args),
          args,
          toolStatus: 'running',
          at,
        };
        items.push(item);
        if (typeof part.id === 'string') toolIndex.set(part.id, item);
      }
    });
  });

  // Goose echoes the final_output JSON as the last assistant text; show it once, as the answer.
  if (finalOutput !== undefined) {
    const lastMsgIdx = items.map((i) => i.kind).lastIndexOf('message');
    if (lastMsgIdx >= 0) items.splice(lastMsgIdx, 1);
    items.push({ id: `final-${finalToolId ?? 'output'}`, kind: 'final', text: finalOutput, at: lastMessageAt });
  }

  return {
    instructions,
    model,
    startedAt: parseTimestamp(root.created_at),
    lastMessageAt: parseTimestamp(root.last_message_at) ?? parseTimestamp(root.updated_at) ?? lastMessageAt,
    items,
    toolCallCount: items.filter((i) => i.kind === 'tool').length,
    finalOutput,
    hasDanglingTool: items.some((i) => i.kind === 'tool' && i.toolStatus === 'running'),
  };
}

export interface ParentVerdict {
  outcome: 'completed' | 'failed';
  text: string;
}

/** Finds Goose's "Subagent <id> completed: …" / "failed: …" message in the parent conversation. */
export function findParentVerdict(parentExport: unknown, subagentSessionId: string): ParentVerdict | null {
  const root = asObj(parentExport) ?? {};
  const conversation = Array.isArray(root.conversation) ? root.conversation : [];
  const escaped = subagentSessionId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\n)Subagent ${escaped} (completed|failed):\\s*([^\\n]*)`);
  for (let i = conversation.length - 1; i >= 0; i -= 1) {
    const msg = asObj(conversation[i]);
    if (msg?.role !== 'user') continue;
    const m = re.exec(textOfContent(msg.content));
    if (m) return { outcome: m[1] as 'completed' | 'failed', text: m[2].trim() };
  }
  return null;
}

export function deriveSubagentStatus(input: {
  verdict: ParentVerdict | null;
  finalOutput?: string;
  subagentRunActive: boolean;
  parentTurnActive: boolean;
  stoppedByUser: boolean;
  hasDanglingTool: boolean;
}): { status: SubagentStatus; source: SubagentActivity['statusSource'] } {
  if (input.verdict) {
    return { status: input.verdict.outcome, source: 'parent' };
  }
  if (input.finalOutput !== undefined) return { status: 'completed', source: 'final_output' };
  if (input.stoppedByUser) return { status: 'interrupted', source: 'stopped' };
  if (input.subagentRunActive || input.parentTurnActive) return { status: 'running', source: 'running' };
  // The parent is idle and no verdict/result ever arrived: a tool left without a response means the
  // run was cut off (Stop before an app restart, crash); otherwise it ended without a result.
  return input.hasDanglingTool
    ? { status: 'interrupted', source: 'stopped' }
    : { status: 'failed', source: 'no_result' };
}

export interface SubagentsHostDeps {
  exportSession: (sessionId: string) => Promise<string>;
  getSessionActiveRunId: (sessionId: string) => Promise<string | null>;
  isParentTurnActive: (sessionId: string) => boolean;
}

const PARENT_EXPORT_TTL_MS = 1000;

export class SubagentsHost {
  private stoppedParents = new Map<string, number>();
  /** Delegate session id → the session that delegated it (from `_meta.goose.subagentSessionId`). */
  private childParents = new Map<string, string>();
  private parentCache = new Map<string, { at: number; data: Promise<unknown> }>();

  constructor(private deps: SubagentsHostDeps) {}

  public recordChild(parentSessionId: string, subagentSessionId: string): boolean {
    if (!subagentSessionId || subagentSessionId === parentSessionId) return false;
    if (this.childParents.get(subagentSessionId) === parentSessionId) return false;
    this.childParents.set(subagentSessionId, parentSessionId);
    return true;
  }

  public parentOf(subagentSessionId: string): string | undefined {
    return this.childParents.get(subagentSessionId);
  }

  public knownChildren(): Array<[child: string, parent: string]> {
    return [...this.childParents.entries()];
  }

  /** Goose reuses session ids after a delete (`YYYYMMDD_n`): forget every link that names a deleted session. */
  public forgetSession(sessionId: string): void {
    this.childParents.delete(sessionId);
    for (const [child, parent] of this.childParents) if (parent === sessionId) this.childParents.delete(child);
  }

  /** Records a user Stop of the parent turn; Goose cancels the parent's delegates with it. */
  public markParentStopped(parentSessionId: string): void {
    this.stoppedParents.set(parentSessionId, Date.now());
  }

  public clearParentStopped(parentSessionId: string): void {
    this.stoppedParents.delete(parentSessionId);
  }

  private exportParent(parentSessionId: string): Promise<unknown> {
    const cached = this.parentCache.get(parentSessionId);
    if (cached && Date.now() - cached.at < PARENT_EXPORT_TTL_MS) return cached.data;
    const data = this.deps
      .exportSession(parentSessionId)
      .then((raw) => JSON.parse(raw) as unknown)
      .catch(() => null);
    this.parentCache.set(parentSessionId, { at: Date.now(), data });
    return data;
  }

  public async getActivity(parentSessionId: string, subagentSessionId: string): Promise<SubagentActivity> {
    const raw = await this.deps.exportSession(subagentSessionId);
    const parsed = parseSubagentSession(JSON.parse(raw) as unknown);
    const [parentExport, activeRunId] = await Promise.all([
      this.exportParent(parentSessionId),
      this.deps.getSessionActiveRunId(subagentSessionId).catch(() => null),
    ]);
    const verdict = parentExport ? findParentVerdict(parentExport, subagentSessionId) : null;
    const stoppedAt = this.stoppedParents.get(parentSessionId);
    const stoppedByUser =
      stoppedAt !== undefined && (parsed.startedAt === undefined || parsed.startedAt <= stoppedAt + 1000);
    const { status, source } = deriveSubagentStatus({
      verdict,
      finalOutput: parsed.finalOutput,
      subagentRunActive: Boolean(activeRunId),
      parentTurnActive: this.deps.isParentTurnActive(parentSessionId),
      stoppedByUser,
      hasDanglingTool: parsed.hasDanglingTool,
    });
    const items =
      status === 'running'
        ? parsed.items
        : parsed.items.map((i) =>
            i.kind === 'tool' && i.toolStatus === 'running' ? { ...i, toolStatus: 'failed' as const } : i,
          );
    return {
      parentSessionId,
      subagentSessionId,
      status,
      statusSource: source,
      instructions: parsed.instructions,
      model: parsed.model,
      startedAt: parsed.startedAt,
      endedAt:
        status === 'running'
          ? undefined
          : source === 'stopped' && stoppedByUser && stoppedAt
            ? stoppedAt
            : parsed.lastMessageAt,
      toolCallCount: parsed.toolCallCount,
      items,
      finalOutput: parsed.finalOutput ?? (verdict?.outcome === 'completed' ? verdict.text : undefined),
      error: verdict?.outcome === 'failed' ? verdict.text : undefined,
      fetchedAt: Date.now(),
    };
  }
}

const LOCAL_AGENT_DIRS = ['.agents/agents', '.goose/agents', '.claude/agents'];

function parseFrontmatter(text: string): { fields: Record<string, string>; body: string } {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!m) return { fields: {}, body: text.replace(/^\uFEFF/, '').trim() };
  const fields: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    let val = kv[2].trim();
    if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
      try {
        const parsed = JSON.parse(val);
        if (typeof parsed === 'string') val = parsed;
      } catch {
        val = val.slice(1, -1);
      }
    } else if (val.startsWith("'") && val.endsWith("'") && val.length >= 2) {
      val = val.slice(1, -1);
    }
    fields[kv[1].toLowerCase()] = val;
  }
  return { fields, body: text.slice(m[0].length).trim() };
}

function formatFrontmatterValue(raw: string): string {
  const clean = raw.replace(/[\r\n]+/g, ' ').trim();
  if (/[:#"'{}[\],&*!|>%@`]|^\s|\s$/.test(clean)) {
    return JSON.stringify(clean);
  }
  return clean;
}

function slugifyAgentName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-_]/g, '')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 64);
  if (!slug) {
    throw new Error('Agent name must contain at least one ASCII letter or digit.');
  }
  return slug;
}

function resolveWorkspaceReal(workspace: string | undefined): string {
  if (!workspace?.trim()) throw new Error('Active workspace is required.');
  const abs = path.resolve(workspace);
  let real: string;
  try {
    real = fs.realpathSync(abs);
  } catch {
    throw new Error('Workspace directory does not exist.');
  }
  if (!fs.statSync(real).isDirectory()) {
    throw new Error('Workspace path is not a directory.');
  }
  return real;
}

function isDirectChildInAllowedDir(dirReal: string, filePath: string): boolean {
  const rel = path.relative(dirReal, filePath);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel) && !rel.includes(path.sep) && !rel.includes('/');
}

function assertAllowedAgentFile(wsReal: string, targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (!resolved.toLowerCase().endsWith('.md')) {
    throw new Error('Agent profile must be a .md file.');
  }
  let checkPath = resolved;
  if (fs.existsSync(resolved)) {
    checkPath = fs.realpathSync(resolved);
    if (!fs.statSync(checkPath).isFile()) {
      throw new Error('Agent profile path is not a file.');
    }
  } else {
    const parent = path.dirname(resolved);
    if (fs.existsSync(parent)) {
      checkPath = path.join(fs.realpathSync(parent), path.basename(resolved));
    }
  }
  for (const rel of LOCAL_AGENT_DIRS) {
    const allowedDir = path.join(wsReal, ...rel.split('/'));
    if (!fs.existsSync(allowedDir)) continue;
    const allowedDirReal = fs.realpathSync(allowedDir);
    if (isDirectChildInAllowedDir(allowedDirReal, checkPath)) {
      return checkPath;
    }
  }
  throw new Error('Agent profile path is outside workspace agent folders.');
}

function writeUtf8Atomic(filePath: string, content: string): void {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content.replace(/^\uFEFF/, ''), 'utf8');
  fs.renameSync(tmp, filePath);
}

/** Listing of project subagent profiles, the same folders Goose's summon searches. */
export function listLocalSubagentProfiles(workspace: string | undefined): LocalSubagentProfile[] {
  if (!workspace) return [];
  const out: LocalSubagentProfile[] = [];
  for (const rel of LOCAL_AGENT_DIRS) {
    const dir = path.join(workspace, ...rel.split('/'));
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isFile() || !ent.name.toLowerCase().endsWith('.md')) continue;
      const file = path.join(dir, ent.name);
      let text: string;
      try {
        text = fs.readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      const { fields: fm, body } = parseFrontmatter(text);
      out.push({
        name: fm.name || ent.name.replace(/\.md$/i, ''),
        description: fm.description || undefined,
        model: fm.model || undefined,
        instructions: body || undefined,
        file,
        origin: rel,
      });
    }
  }
  return out.sort((a, b) => a.origin.localeCompare(b.origin) || a.name.localeCompare(b.name));
}

export function saveLocalSubagentProfile(
  workspace: string | undefined,
  input: LocalSubagentProfileInput,
): LocalSubagentProfile {
  const wsReal = resolveWorkspaceReal(workspace);
  const name = input.name?.trim() ?? '';
  if (!name) throw new Error('Agent name is required.');
  const instructions = input.instructions?.trim() ?? '';
  if (!instructions) throw new Error('Agent instructions are required.');
  const description = input.description?.trim() || undefined;
  const model = input.model?.trim() || undefined;

  const origin = input.origin ?? '.agents/agents';
  if (!LOCAL_AGENT_DIRS.includes(origin)) {
    throw new Error(`Unsupported agent folder: ${origin}`);
  }

  let prevReal: string | undefined;
  if (input.previousFile) {
    prevReal = assertAllowedAgentFile(wsReal, input.previousFile);
  }

  const slug = slugifyAgentName(name);
  const targetDir = path.join(wsReal, ...origin.split('/'));
  fs.mkdirSync(targetDir, { recursive: true });
  const targetDirReal = fs.realpathSync(targetDir);
  if (!isDirectChildInAllowedDir(targetDirReal, path.join(targetDirReal, `${slug}.md`))) {
    throw new Error('Invalid agent file path.');
  }
  const targetFile = path.join(targetDirReal, `${slug}.md`);

  const sameFile =
    prevReal !== undefined &&
    (process.platform === 'win32'
      ? prevReal.toLowerCase() === targetFile.toLowerCase()
      : prevReal === targetFile);
  if (!sameFile && fs.existsSync(targetFile)) {
    throw new Error('An agent profile with this name already exists.');
  }

  const lines = ['---', `name: ${formatFrontmatterValue(name)}`];
  if (description) lines.push(`description: ${formatFrontmatterValue(description)}`);
  if (model) lines.push(`model: ${formatFrontmatterValue(model)}`);
  lines.push('---', '', instructions, '');

  writeUtf8Atomic(targetFile, lines.join('\n'));
  if (prevReal && !sameFile && fs.existsSync(prevReal)) {
    fs.unlinkSync(prevReal);
  }

  return {
    name,
    description,
    model,
    instructions,
    file: targetFile,
    origin,
  };
}

export function deleteLocalSubagentProfile(workspace: string | undefined, filePath: string): boolean {
  const wsReal = resolveWorkspaceReal(workspace);
  if (!filePath?.trim()) throw new Error('Agent file path is required.');
  const targetReal = assertAllowedAgentFile(wsReal, filePath);
  if (!fs.existsSync(targetReal)) return false;
  fs.unlinkSync(targetReal);
  return true;
}
