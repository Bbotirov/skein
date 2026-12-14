import type { ToolCallItem, TranscriptMessage } from '../../../shared/chat';

/**
 * Right dock data derived from one task's transcript. Live turns and Goose replay feed the same
 * tool items, so every section survives a restart without a separate store.
 */

export interface TaskToolRef {
  tool: ToolCallItem;
  /** Best known start time (tool, else its group, else message). */
  at: number;
}

export function collectTaskTools(messages: TranscriptMessage[]): TaskToolRef[] {
  const out: TaskToolRef[] = [];
  for (const msg of messages) {
    if (msg.role !== 'assistant') continue;
    const msgAt = Date.parse(msg.timestamp) || 0;
    for (const block of msg.blocks) {
      if (block.type !== 'tool_group') continue;
      for (const tool of block.tools) out.push({ tool, at: tool.startedAt ?? block.startedAt ?? msgAt });
    }
  }
  return out;
}

// ---------------------------------------------------------------- Skills & MCP (B)

export interface ToolUsageEntry {
  kind: 'skill' | 'mcp';
  name: string;
  count: number;
  lastUsedAt: number;
}

const NAME_TO_EXTENSION: Record<string, string> = {
  Write: 'developer',
  Edit: 'developer',
  Bash: 'developer',
  Glob: 'developer',
  Read: 'developer',
  Load: 'developer',
  ReadImage: 'developer',
  analyze: 'developer',
  RunSubagent: 'summon',
  LoadSource: 'summon',
  UseSkill: 'skills',
};

export function toolExtension(tool: ToolCallItem): string {
  if (tool.extension) return tool.extension;
  const raw = tool.rawName ?? tool.name;
  const sep = raw.indexOf('__');
  if (sep > 0) return raw.slice(0, sep);
  return NAME_TO_EXTENSION[tool.name] ?? 'other';
}

export function skillNameOf(tool: ToolCallItem): string | null {
  if (tool.name !== 'UseSkill' && tool.rawName !== 'load_skill') return null;
  const input = tool.input ?? {};
  for (const key of ['name', 'skill', 'skill_name', 'skillName', 'source']) {
    const v = input[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return tool.summary?.trim() || 'skill';
}

/** Skills loaded via `load_skill` and extensions whose tools ran, with call counts and last use. */
export function collectToolUsage(messages: TranscriptMessage[]): ToolUsageEntry[] {
  const map = new Map<string, ToolUsageEntry>();
  for (const { tool, at } of collectTaskTools(messages)) {
    const skill = skillNameOf(tool);
    const kind: ToolUsageEntry['kind'] = skill ? 'skill' : 'mcp';
    const name = skill ?? toolExtension(tool);
    const key = `${kind}:${name}`;
    const prev = map.get(key);
    if (prev) {
      prev.count += 1;
      prev.lastUsedAt = Math.max(prev.lastUsedAt, at);
    } else {
      map.set(key, { kind, name, count: 1, lastUsedAt: at });
    }
  }
  return [...map.values()].sort((a, b) => b.lastUsedAt - a.lastUsedAt || b.count - a.count);
}

// ---------------------------------------------------------------- Web reading (C)

export const WEB_PAGES_LIMIT = 50;

export interface WebPage {
  url: string;
  domain: string;
  title: string;
  lastAt: number;
}

export interface WebDomainGroup {
  domain: string;
  pages: WebPage[];
}

const URL_RE = /https?:\/\/[^\s"'<>()[\]{}`\\]+/gi;
const WEB_TOOL_RE = /fetch|web|search|brows|playwright|puppeteer|chrome|computer|http|scrape|crawl|navigate/i;

export function normalizeUrl(raw: string): string | null {
  let trimmed = raw.replace(/[.,;:!?'"*_]+$/, '');
  while (/[)\]]$/.test(trimmed) && (trimmed.match(/[([]/g)?.length ?? 0) < (trimmed.match(/[)\]]/g)?.length ?? 0)) {
    trimmed = trimmed.slice(0, -1).replace(/[.,;:!?'"*_]+$/, '');
  }
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (!u.hostname || u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]') return null;
  u.hash = '';
  let out = u.toString();
  if (out.endsWith('/') && u.pathname !== '/') out = out.slice(0, -1);
  return out;
}

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

function pathTitle(url: string): string {
  try {
    const u = new URL(url);
    const p = decodeURIComponent(u.pathname).replace(/\/+$/, '');
    return p && p !== '/' ? p : u.hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

/** URLs in a text with an optional title from `[title](url)` markdown or a `Title:` line just above. */
export function extractUrlsFromText(text: string): Array<{ url: string; title?: string }> {
  const out: Array<{ url: string; title?: string }> = [];
  const md = /\[([^\]\n]{1,160})\]\((https?:\/\/[^\s)]+)\)/g;
  let m: RegExpExecArray | null;
  const titled = new Map<string, string>();
  while ((m = md.exec(text))) {
    const n = normalizeUrl(m[2]);
    if (n) titled.set(n, m[1].trim());
  }
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const raw of line.match(URL_RE) ?? []) {
      const n = normalizeUrl(raw);
      if (!n) continue;
      let title = titled.get(n);
      if (!title) {
        const prev = (lines[i - 1] ?? '').match(/^\s*(?:title|name)\s*:\s*(.+)$/i);
        if (prev) title = prev[1].trim();
      }
      out.push(title ? { url: n, title } : { url: n });
    }
  });
  return out;
}

function urlsFromInput(input: Record<string, unknown> | undefined): string[] {
  if (!input) return [];
  const out: string[] = [];
  const walk = (v: unknown, depth: number) => {
    if (depth > 3) return;
    if (typeof v === 'string') {
      for (const raw of v.match(URL_RE) ?? []) out.push(raw);
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
    else if (v && typeof v === 'object') Object.values(v).forEach((x) => walk(x, depth + 1));
  };
  walk(input, 0);
  return out;
}

export function isWebTool(tool: ToolCallItem): boolean {
  const id = `${tool.extension ?? ''} ${tool.rawName ?? ''} ${tool.name}`;
  if (WEB_TOOL_RE.test(id)) return true;
  const input = tool.input ?? {};
  return typeof input.url === 'string' || typeof input.uri === 'string' || typeof input.href === 'string';
}

/** Pages the task fetched, searched or browsed: deduped, newest first, capped at 50. */
export function collectWebPages(messages: TranscriptMessage[], limit = WEB_PAGES_LIMIT): WebPage[] {
  const byUrl = new Map<string, WebPage>();
  const add = (url: string, at: number, title?: string) => {
    const n = normalizeUrl(url);
    if (!n) return;
    const key = n.replace(/^(https?:\/\/)www\./i, '$1');
    const prev = byUrl.get(key);
    if (prev) {
      prev.lastAt = Math.max(prev.lastAt, at);
      if (title && prev.title === pathTitle(n)) prev.title = title;
      return;
    }
    byUrl.set(key, { url: n, domain: domainOf(n), title: title || pathTitle(n), lastAt: at });
  };
  for (const { tool, at } of collectTaskTools(messages)) {
    if (!isWebTool(tool)) continue;
    for (const u of urlsFromInput(tool.input)) add(u, at);
    if (tool.output) for (const { url, title } of extractUrlsFromText(tool.output)) add(url, at, title);
  }
  return [...byUrl.values()].sort((a, b) => b.lastAt - a.lastAt).slice(0, limit);
}

export function groupPagesByDomain(pages: WebPage[]): WebDomainGroup[] {
  const groups = new Map<string, WebPage[]>();
  for (const p of pages) groups.set(p.domain, [...(groups.get(p.domain) ?? []), p]);
  return [...groups.entries()].map(([domain, list]) => ({ domain, pages: list }));
}

// ---------------------------------------------------------------- Files: Source (C) and Artifact (D)

export interface TaskFile {
  path: string;
  name: string;
  at: number;
  /** read: a tool read it; attached: the user attached it; written: a tool created/changed it. */
  origin: 'read' | 'attached' | 'written';
}

const READ_TOOLS = new Set(['Read', 'Load', 'ReadImage', 'analyze']);
const WRITE_TOOLS = new Set(['Write', 'Edit']);

function toolPath(tool: ToolCallItem): string | null {
  const input = tool.input ?? {};
  for (const key of ['path', 'file_path', 'target_file', 'filePath']) {
    const v = input[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return tool.artifactPath?.trim() || null;
}

export function isAbsolutePath(p: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\') || p.startsWith('/');
}

export function resolveTaskPath(p: string, cwd?: string): string {
  if (isAbsolutePath(p) || !cwd) return p;
  const sep = cwd.includes('\\') ? '\\' : '/';
  return `${cwd.replace(/[\\/]+$/, '')}${sep}${p.replace(/^\.[\\/]/, '').replace(/[\\/]/g, sep)}`;
}

function fileKey(p: string): string {
  return p.replace(/\\/g, '/').toLowerCase();
}

function baseName(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p;
}

/** Files the task created or changed (Write/Edit, browser_screenshot, or local artifact blocks), newest first. */
export function collectArtifacts(messages: TranscriptMessage[], cwd?: string): TaskFile[] {
  const byPath = new Map<string, TaskFile>();
  for (const msg of messages) {
    if (msg.role !== 'assistant') continue;
    const msgAt = Date.parse(msg.timestamp) || 0;
    for (const block of msg.blocks) {
      if (block.type !== 'artifact' || !block.path) continue;
      const full = resolveTaskPath(block.path, cwd);
      const at = Date.parse(block.createdAt) || msgAt;
      const prev = byPath.get(fileKey(full));
      if (!prev || prev.at <= at) {
        byPath.set(fileKey(full), { path: full, name: block.name || baseName(full), at, origin: 'written' });
      }
    }
  }
  for (const { tool, at } of collectTaskTools(messages)) {
    if (tool.status === 'failed' || tool.status === 'aborted') continue;
    let raw: string | null = null;
    if (WRITE_TOOLS.has(tool.name)) {
      raw = toolPath(tool);
    } else if (tool.output) {
      const m = /Saved browser screenshot: (.+?\.png)\s*$/im.exec(tool.output);
      if (m) raw = m[1].trim();
      else {
        const uiMatch = /^SKEIN_UI_ARTIFACT:(\{[^\r\n]+\})/m.exec(tool.output);
        if (uiMatch) {
          try {
            const meta = JSON.parse(uiMatch[1]) as { path?: unknown };
            if (typeof meta.path === 'string' && meta.path.trim()) raw = meta.path.trim();
          } catch {
            // ignore
          }
        }
      }
    }
    if (!raw) continue;
    const full = resolveTaskPath(raw, cwd);
    const prev = byPath.get(fileKey(full));
    if (!prev || prev.at <= at) byPath.set(fileKey(full), { path: full, name: baseName(full), at, origin: 'written' });
  }
  return [...byPath.values()].sort((a, b) => b.at - a.at);
}

/** Local sources: files a tool read and files the user attached. Web pages live in Web reading. */
export function collectFileSources(messages: TranscriptMessage[], cwd?: string): TaskFile[] {
  const byPath = new Map<string, TaskFile>();
  const add = (p: string, at: number, origin: TaskFile['origin']) => {
    const full = resolveTaskPath(p, cwd);
    const prev = byPath.get(fileKey(full));
    if (!prev || prev.at <= at) byPath.set(fileKey(full), { path: full, name: baseName(full), at, origin });
  };
  for (const msg of messages) {
    if (msg.role !== 'user') continue;
    const at = Date.parse(msg.timestamp) || 0;
    for (const att of msg.attachments ?? []) if (att.path) add(att.path, at, 'attached');
  }
  for (const { tool, at } of collectTaskTools(messages)) {
    if (!READ_TOOLS.has(tool.name) || tool.status === 'failed') continue;
    const raw = toolPath(tool);
    if (raw && !/^https?:/i.test(raw)) add(raw, at, 'read');
  }
  return [...byPath.values()].sort((a, b) => b.at - a.at);
}
