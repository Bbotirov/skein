/** Global search over workspace files and task messages (S16-4 block F). Pure helpers, shared by main and renderer. */

export interface TextRange {
  start: number;
  end: number;
}

export interface FileSearchHit {
  kind: 'file';
  id: string;
  path: string;
  line: number;
  text: string;
  ranges: TextRange[];
}

export interface MessageSearchHit {
  kind: 'message';
  id: string;
  sessionId: string;
  sessionTitle: string;
  role: 'user' | 'assistant';
  snippet: string;
  ranges: TextRange[];
  createdAt: number;
}

export interface RecentTaskHit {
  kind: 'task';
  id: string;
  sessionId: string;
  title: string;
  subtitle: string;
}

export type GlobalSearchHit = FileSearchHit | MessageSearchHit | RecentTaskHit;

export interface GlobalSearchRequest {
  query: string;
  /** Workspace folder for the file search; null skips files. */
  cwd: string | null;
  /** Limit messages to one task; null searches every task. */
  sessionId: string | null;
  limit?: number;
}

export interface GlobalSearchResult {
  files: FileSearchHit[];
  messages: MessageSearchHit[];
  recent: RecentTaskHit[];
  fileEngine: 'ripgrep' | 'builtin' | 'none';
  truncated: boolean;
}

/** Case-insensitive occurrences of `query` in `text` (Unicode-aware via toLowerCase). */
export function findRanges(text: string, query: string, max = 20): TextRange[] {
  const q = query.toLowerCase();
  if (!q) return [];
  const hay = text.toLowerCase();
  const out: TextRange[] = [];
  let from = 0;
  while (out.length < max) {
    const at = hay.indexOf(q, from);
    if (at < 0) break;
    out.push({ start: at, end: at + q.length });
    from = at + q.length;
  }
  return out;
}

/** Splits text into plain/marked parts for rendering a highlight. */
export function splitHighlight(text: string, ranges: TextRange[]): Array<{ text: string; mark: boolean }> {
  const parts: Array<{ text: string; mark: boolean }> = [];
  let pos = 0;
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) {
    if (r.start < pos || r.end > text.length) continue;
    if (r.start > pos) parts.push({ text: text.slice(pos, r.start), mark: false });
    parts.push({ text: text.slice(r.start, r.end), mark: true });
    pos = r.end;
  }
  if (pos < text.length) parts.push({ text: text.slice(pos), mark: false });
  return parts;
}

/** A one-line window around the first match, with ranges relative to the snippet. */
export function makeSnippet(text: string, query: string, radius = 60): { snippet: string; ranges: TextRange[] } {
  const flat = text.replace(/\s+/g, ' ').trim();
  const first = findRanges(flat, query, 1)[0];
  if (!first) return { snippet: flat.slice(0, radius * 2), ranges: [] };
  const start = Math.max(0, first.start - radius);
  const end = Math.min(flat.length, first.end + radius);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < flat.length ? '…' : '';
  const body = flat.slice(start, end);
  const ranges = findRanges(body, query).map((r) => ({ start: r.start + prefix.length, end: r.end + prefix.length }));
  return { snippet: `${prefix}${body}${suffix}`, ranges };
}

/** Visible text of a Goose `messages.content_json` value; tool calls, images and thinking are skipped. */
export function extractMessageText(contentJson: string): string {
  try {
    const parts = JSON.parse(contentJson) as Array<{ type?: string; text?: string }>;
    if (!Array.isArray(parts)) return '';
    return parts
      .filter((p) => p && p.type === 'text' && typeof p.text === 'string')
      .map((p) => p.text as string)
      .join('\n')
      .trim();
  } catch {
    return '';
  }
}

/** Goose stores the turn context and other hidden notes as user messages with userVisible=false. */
export function isUserVisible(metadataJson: string | null | undefined): boolean {
  if (!metadataJson) return true;
  try {
    const meta = JSON.parse(metadataJson) as { userVisible?: boolean };
    return meta.userVisible !== false;
  } catch {
    return true;
  }
}

interface RgMatch {
  type: string;
  data?: {
    path?: { text?: string };
    lines?: { text?: string };
    line_number?: number;
    submatches?: Array<{ start: number; end: number }>;
  };
}

/** Parses `rg --json` output lines into file hits; paths become cwd-relative with forward slashes. */
export function parseRipgrepJson(output: string, cwd: string): FileSearchHit[] {
  const base = cwd.replace(/\\/g, '/').replace(/\/+$/, '');
  const hits: FileSearchHit[] = [];
  for (const raw of output.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    let ev: RgMatch;
    try {
      ev = JSON.parse(raw) as RgMatch;
    } catch {
      continue;
    }
    if (ev.type !== 'match' || !ev.data?.path?.text || typeof ev.data.line_number !== 'number') continue;
    const abs = ev.data.path.text.replace(/\\/g, '/');
    const rel = abs.toLowerCase().startsWith(`${base.toLowerCase()}/`) ? abs.slice(base.length + 1) : abs.replace(/^\.\//, '');
    const lineText = (ev.data.lines?.text ?? '').replace(/\r?\n$/, '');
    const text = lineText.length > 400 ? lineText.slice(0, 400) : lineText;
    const ranges = (ev.data.submatches ?? [])
      .map((s) => ({ start: byteToCharIndex(lineText, s.start), end: byteToCharIndex(lineText, s.end) }))
      .filter((r) => r.end <= text.length);
    hits.push({ kind: 'file', id: `${rel}:${ev.data.line_number}`, path: rel, line: ev.data.line_number, text, ranges });
  }
  return dedupeHits(hits);
}

/** ripgrep reports UTF-8 byte offsets; the UI needs UTF-16 indexes. */
export function byteToCharIndex(text: string, byteOffset: number): number {
  let bytes = 0;
  let i = 0;
  for (const ch of text) {
    if (bytes >= byteOffset) break;
    const cp = ch.codePointAt(0) ?? 0;
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    i += ch.length;
  }
  return i;
}

/** Keeps the first hit per id (file:line or session:message). */
export function dedupeHits<T extends { id: string }>(hits: T[]): T[] {
  const seen = new Set<string>();
  return hits.filter((h) => (seen.has(h.id) ? false : (seen.add(h.id), true)));
}
