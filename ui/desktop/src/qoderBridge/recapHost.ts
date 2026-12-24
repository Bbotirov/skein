import fs from 'node:fs';
import path from 'node:path';
import type { RecapTurnInput, TaskRecap } from '../shared/recap';
import { writeUtf8NoBom } from './providerConfig';

export const RECAP_SYSTEM_MARKER = 'Skein task recap';
export const RECAP_MAX_LINES = 4;
const RECAP_LINE_MAX = 140;

function clip(text: string, max: number): string {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

function baseName(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p;
}

/** Local fallback: last user goal + changed files + tools; never empty for a real turn. */
export function buildHeuristicRecap(input: RecapTurnInput): string[] {
  const lines: string[] = [];
  const goal = clip(input.userGoal, 110);
  if (goal) lines.push(`Goal: ${goal}`);
  if (input.changedFiles.length > 0) {
    const names = [...new Set(input.changedFiles.map(baseName))];
    const shown = names.slice(0, 3).join(', ');
    lines.push(`Changed ${names.length} file${names.length === 1 ? '' : 's'}: ${shown}${names.length > 3 ? ` +${names.length - 3}` : ''}`);
  }
  if (input.tools.length > 0) {
    const counts = new Map<string, number>();
    for (const t of input.tools) counts.set(t, (counts.get(t) ?? 0) + 1);
    const top = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([n, c]) => (c > 1 ? `${n} ×${c}` : n))
      .join(', ');
    lines.push(`Tools: ${top}`);
  }
  const firstSentence = input.assistantText.trim().split(/(?<=[.!?])\s|\n/)[0] ?? '';
  if (input.status === 'error') lines.push('Last turn ended with an error.');
  else if (input.status === 'aborted') lines.push('Last turn was stopped.');
  else if (firstSentence.trim()) lines.push(`Result: ${clip(firstSentence, 110)}`);
  return lines.slice(0, RECAP_MAX_LINES).map((l) => clip(l, RECAP_LINE_MAX));
}

/** Model answer → 2–4 clean lines (bullets, numbering, quotes and headings stripped). */
export function parseRecapResponse(raw: string): string[] {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const lines = text
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/^\s*(?:[-*•·]|\d+[.)])\s*/, '')
        .replace(/^#+\s*/, '')
        .replace(/^["'`]+|["'`]+$/g, '')
        .replace(/\*\*/g, '')
        .trim(),
    )
    .filter((l) => l && !/^(recap|summary)\s*:?$/i.test(l));
  return lines.slice(0, RECAP_MAX_LINES).map((l) => clip(l, RECAP_LINE_MAX));
}

export function buildRecapPrompt(input: RecapTurnInput): { system: string; user: string } {
  const system =
    `${RECAP_SYSTEM_MARKER}. Write 2-4 short plain lines (no bullets, no markdown) that tell the user ` +
    'what was done in this task so far and what is being decided or left. Max 120 characters per line.';
  const user = [
    `User goal: ${clip(input.userGoal, 600)}`,
    input.changedFiles.length ? `Changed files: ${input.changedFiles.slice(0, 12).join(', ')}` : 'Changed files: none',
    input.tools.length ? `Tools used: ${[...new Set(input.tools)].slice(0, 12).join(', ')}` : 'Tools used: none',
    `Turn status: ${input.status}`,
    `Assistant answer: ${clip(input.assistantText, 1200)}`,
  ].join('\n');
  return { system, user };
}

export interface RecapModelTarget {
  engine: 'openai' | 'anthropic';
  url: string;
  model: string;
  apiKey?: string;
}

/** Resolves the active model's endpoint from the isolated Goose custom-provider file. */
export function resolveRecapTarget(
  gooseRoot: string | undefined,
  providerId: string,
  modelName: string,
  env: NodeJS.ProcessEnv = process.env,
): RecapModelTarget | null {
  if (!gooseRoot) return null;
  const file = path.join(gooseRoot, 'config', 'custom_providers', `${providerId}.json`);
  let cfg: Record<string, unknown>;
  try {
    cfg = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
  const base = typeof cfg.base_url === 'string' ? cfg.base_url.replace(/\/+$/, '') : '';
  if (!base) return null;
  const engine = cfg.engine === 'anthropic' ? 'anthropic' : 'openai';
  const basePath =
    typeof cfg.base_path === 'string' && cfg.base_path.trim()
      ? cfg.base_path.replace(/^\/+/, '')
      : engine === 'anthropic'
        ? 'v1/messages'
        : 'v1/chat/completions';
  // S25-K: a Responses endpoint does not take a Chat Completions body; the recap stays heuristic.
  if (engine === 'openai' && /(^|\/)responses$/.test(basePath)) return null;
  const keyEnv = typeof cfg.api_key_env === 'string' ? cfg.api_key_env : '';
  const apiKey = keyEnv ? env[keyEnv]?.trim() : undefined;
  if (cfg.requires_auth === true && !apiKey) return null;
  return { engine, url: `${base}/${basePath}`, model: modelName, ...(apiKey ? { apiKey } : {}) };
}

export async function requestModelRecap(
  target: RecapModelTarget,
  input: RecapTurnInput,
  timeoutMs = 20000,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<string[]> {
  const { system, user } = buildRecapPrompt(input);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let body: Record<string, unknown>;
  if (target.engine === 'anthropic') {
    if (target.apiKey) headers['x-api-key'] = target.apiKey;
    headers['anthropic-version'] = '2023-06-01';
    body = { model: target.model, max_tokens: 220, system, messages: [{ role: 'user', content: user }] };
  } else {
    if (target.apiKey) headers.Authorization = `Bearer ${target.apiKey}`;
    body = {
      model: target.model,
      stream: false,
      max_tokens: 220,
      temperature: 0.2,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    };
  }
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const resp = await fetchImpl(target.url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([timeoutSignal, signal]) : timeoutSignal,
  });
  if (!resp.ok) throw new Error(`recap request failed: HTTP ${resp.status}`);
  const json = (await resp.json()) as Record<string, unknown>;
  let text: string;
  if (target.engine === 'anthropic') {
    const content = Array.isArray(json.content) ? json.content : [];
    text = content.map((c) => (c && typeof c === 'object' && typeof (c as { text?: unknown }).text === 'string' ? (c as { text: string }).text : '')).join('\n');
  } else {
    const choice = Array.isArray(json.choices) ? (json.choices[0] as Record<string, unknown> | undefined) : undefined;
    const msg = choice?.message as Record<string, unknown> | undefined;
    text = typeof msg?.content === 'string' ? msg.content : '';
  }
  const lines = parseRecapResponse(text);
  if (lines.length === 0) throw new Error('recap response was empty');
  return lines;
}

/** Keeps at most one model recap request in flight and aborts stale recaps when a new one starts or turn begins. */
export class RecapCoordinator {
  private current: { sessionId: string; controller: AbortController } | null = null;

  public start(sessionId: string): { signal: AbortSignal; controller: AbortController } {
    if (this.current) this.current.controller.abort();
    const controller = new AbortController();
    this.current = { sessionId, controller };
    return { signal: controller.signal, controller };
  }

  public cancelAll(): void {
    if (this.current) this.current.controller.abort();
    this.current = null;
  }

  public finish(sessionId: string, controller: AbortController): void {
    if (this.current && this.current.sessionId === sessionId && this.current.controller === controller) {
      this.current = null;
    }
  }

  public activeCount(): number {
    return this.current ? 1 : 0;
  }
}

/** Per-session recap persisted next to the UI store (survives restarts). */
export class RecapStore {
  private readonly file: string;
  private cache: Record<string, TaskRecap> | null = null;

  constructor(dir: string) {
    this.file = path.join(dir, 'recaps.json');
  }

  private load(): Record<string, TaskRecap> {
    if (this.cache) return this.cache;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.cache = raw && typeof raw === 'object' ? (raw as Record<string, TaskRecap>) : {};
    } catch {
      this.cache = {};
    }
    return this.cache;
  }

  public get(sessionId: string): TaskRecap | null {
    return this.load()[sessionId] ?? null;
  }

  public set(recap: TaskRecap): void {
    const all = this.load();
    all[recap.sessionId] = recap;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    writeUtf8NoBom(this.file, `${JSON.stringify(all, null, 2)}\n`);
  }

  public delete(sessionId: string): void {
    const all = this.load();
    if (!(sessionId in all)) return;
    delete all[sessionId];
    writeUtf8NoBom(this.file, `${JSON.stringify(all, null, 2)}\n`);
  }
}
