import type { TranscriptMessage } from './chat';
import { messageMarkdown } from './messageText';

/** Share chat history (S18-A): one task exported as JSON, Markdown, HTML or PDF, saved locally. */

export type ShareFormat = 'json' | 'markdown' | 'html' | 'pdf';

export const SHARE_FORMATS: readonly ShareFormat[] = ['json', 'markdown', 'html', 'pdf'];

export const SHARE_EXTENSIONS: Record<ShareFormat, string> = {
  json: 'json',
  markdown: 'md',
  html: 'html',
  pdf: 'pdf',
};

export interface ShareSource {
  url: string;
  title: string;
  domain: string;
}

export interface ShareImage {
  /** data: or http(s) URL, or an absolute local path the main process embeds. */
  src: string;
  label?: string;
}

export interface ShareToolCall {
  name: string;
  summary: string;
  status: string;
  input?: string;
  output?: string;
}

export interface ShareMessage {
  role: 'user' | 'assistant';
  time: string;
  text: string;
  status?: string;
  tools: ShareToolCall[];
  attachments: Array<{ name: string; kind: string; path?: string }>;
  images: ShareImage[];
  sources: ShareSource[];
}

export interface ShareDoc {
  app: 'Skein';
  taskId: string;
  title: string;
  cwd?: string;
  createdAt?: string;
  updatedAt?: string;
  exportedAt: string;
  messages: ShareMessage[];
}

export interface ShareSaveRequest {
  doc: ShareDoc;
  format: ShareFormat;
  includeImages: boolean;
  openFolder: boolean;
  /** Absolute folder; empty means the default `<dataDir>/exports`. */
  folder?: string;
}

export type ShareSaveResult = { ok: true; path: string; bytes: number } | { ok: false; error: string };

export interface SharePreview {
  format: ShareFormat;
  /** html for html/pdf, plain text for json/markdown. */
  kind: 'html' | 'text';
  content: string;
}

const TOOL_TEXT_MAX = 4000;

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}\n… (${text.length - max} more characters)` : text;
}

/** Builds the export document from the transcript the UI shows. Sources come from the caller (per message). */
export function buildShareDoc(
  task: { id: string; title: string; cwd?: string; createdAt?: string; updatedAt?: string; messages: TranscriptMessage[] },
  sourcesFor: (msg: TranscriptMessage) => ShareSource[] = () => [],
  now: Date = new Date(),
): ShareDoc {
  return {
    app: 'Skein',
    taskId: task.id,
    title: task.title,
    ...(task.cwd ? { cwd: task.cwd } : {}),
    ...(task.createdAt ? { createdAt: task.createdAt } : {}),
    ...(task.updatedAt ? { updatedAt: task.updatedAt } : {}),
    exportedAt: now.toISOString(),
    messages: task.messages
      .filter((m) => !m.isSidechain)
      .map((m) => {
        const tools: ShareToolCall[] = [];
        const images: ShareImage[] = [];
        for (const b of m.blocks) {
          if (b.type !== 'tool_group') continue;
          for (const t of b.tools) {
            tools.push({
              name: t.rawName || t.name,
              summary: t.summary,
              status: t.status,
              ...(t.input && Object.keys(t.input).length ? { input: clip(JSON.stringify(t.input), TOOL_TEXT_MAX) } : {}),
              ...(t.output ? { output: clip(t.output, TOOL_TEXT_MAX) } : {}),
            });
            for (const img of t.images ?? []) images.push({ src: img.url, ...(img.label ? { label: img.label } : {}) });
          }
        }
        for (const a of m.attachments ?? []) {
          if (a.kind === 'image' && a.path) images.push({ src: a.path, label: a.name });
        }
        return {
          role: m.role,
          time: m.timestamp,
          text: messageMarkdown(m.blocks as Array<{ type: string; text?: string }>),
          ...(m.status && m.status !== 'done' ? { status: m.status } : {}),
          tools,
          attachments: (m.attachments ?? []).map((a) => ({ name: a.name, kind: a.kind, ...(a.path ? { path: a.path } : {}) })),
          images,
          sources: sourcesFor(m),
        };
      }),
  };
}

/** Well-known credential shapes; known secret values (vault, env) are passed separately. */
const SECRET_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{12,}/g,
  /\bnvapi-[A-Za-z0-9_-]{12,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\bhf_[A-Za-z0-9]{20,}/g,
  /(\bBearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi,
  /((?:api[_-]?key|access[_-]?token|secret|password|passwd|authorization)["']?\s*[:=]\s*["']?)[^\s"',;]{6,}/gi,
];

export const REDACTED = '[redacted]';

const INTERNAL_PROXY_URL_RE = /(https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+\/)[0-9a-f]{24,}(\/p\/)/gi;
const INTERNAL_PROXY_HINT_RE = /\/p\//i;

/** SK-QA-007/013: strip the loopback ModelProxy secret run token from any user-visible text/error. */
export function sanitizeInternalProxyUrls(text: string): string {
  if (!INTERNAL_PROXY_HINT_RE.test(text)) return text;
  return text.replace(INTERNAL_PROXY_URL_RE, `$1${REDACTED}$2`);
}

export function redactSecrets(text: string, knownSecrets: readonly string[] = []): string {
  let out = sanitizeInternalProxyUrls(text);
  for (const secret of knownSecrets) {
    if (secret && secret.length >= 6) out = out.split(secret).join(REDACTED);
  }
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, (match, prefix?: unknown) => (typeof prefix === 'string' && match.startsWith(prefix) ? `${prefix}${REDACTED}` : REDACTED));
  }
  return out;
}

/** Applies redaction to every text field of the document (titles, messages, tool I/O, sources, paths). */
export function redactShareDoc(doc: ShareDoc, knownSecrets: readonly string[] = []): ShareDoc {
  const r = (s: string) => redactSecrets(s, knownSecrets);
  return {
    ...doc,
    title: r(doc.title),
    ...(doc.cwd ? { cwd: r(doc.cwd) } : {}),
    messages: doc.messages.map((m) => ({
      ...m,
      text: r(m.text),
      tools: m.tools.map((t) => ({
        ...t,
        summary: r(t.summary),
        ...(t.input !== undefined ? { input: r(t.input) } : {}),
        ...(t.output !== undefined ? { output: r(t.output) } : {}),
      })),
      attachments: m.attachments.map((a) => ({ ...a, name: r(a.name), ...(a.path ? { path: r(a.path) } : {}) })),
      images: m.images.map((i) => ({ ...i, src: i.src.startsWith('data:') ? i.src : r(i.src), ...(i.label ? { label: r(i.label) } : {}) })),
      sources: m.sources.map((s) => ({ ...s, url: r(s.url), title: r(s.title) })),
    })),
  };
}

export function withoutImages(doc: ShareDoc): ShareDoc {
  return { ...doc, messages: doc.messages.map((m) => ({ ...m, images: [] })) };
}

export function shareFileName(title: string, taskId: string, format: ShareFormat, now: Date = new Date()): string {
  const slug =
    title
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/g, '') || taskId.replace(/[^\w-]+/g, '-');
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return `skein-${slug}-${date}.${SHARE_EXTENSIONS[format]}`;
}

export function shareToJson(doc: ShareDoc): string {
  return `${JSON.stringify(doc, null, 2)}\n`;
}

function fence(text: string): string {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((m) => m.length));
  const ticks = '`'.repeat(longest + 1);
  return `${ticks}\n${text}\n${ticks}`;
}

function localTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function shareToMarkdown(doc: ShareDoc): string {
  const lines: string[] = [`# ${doc.title}`, ''];
  const meta = [
    doc.createdAt ? `Created: ${localTime(doc.createdAt)}` : '',
    doc.updatedAt ? `Updated: ${localTime(doc.updatedAt)}` : '',
    `Exported: ${localTime(doc.exportedAt)}`,
    doc.cwd ? `Workspace: \`${doc.cwd}\`` : '',
  ].filter(Boolean);
  lines.push(meta.join(' · '), '');
  for (const m of doc.messages) {
    lines.push(`## ${m.role === 'user' ? 'User' : 'Assistant'} · ${localTime(m.time)}${m.status ? ` (${m.status})` : ''}`, '');
    if (m.attachments.length) {
      lines.push(`Attachments: ${m.attachments.map((a) => `\`${a.name}\``).join(', ')}`, '');
    }
    if (m.text.trim()) lines.push(m.text.trim(), '');
    for (const t of m.tools) {
      lines.push(`<details><summary>Tool: ${t.name} — ${t.summary} (${t.status})</summary>`, '');
      if (t.input) lines.push('Input:', '', fence(t.input), '');
      if (t.output) lines.push('Output:', '', fence(t.output), '');
      lines.push('</details>', '');
    }
    for (const img of m.images) lines.push(`![${img.label ?? 'image'}](${img.src})`, '');
    if (m.sources.length) {
      lines.push('Sources:', '');
      for (const s of m.sources) lines.push(`- [${s.title}](${s.url}) — ${s.domain}`);
      lines.push('');
    }
  }
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function safeHref(url: string): string | null {
  return /^https?:\/\//i.test(url) ? url : null;
}

function safeImgSrc(src: string): string | null {
  return /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,/i.test(src) || /^https?:\/\//i.test(src) ? src : null;
}

function paragraphs(text: string): string {
  return text
    .trim()
    .split(/\n{2,}/)
    .map((p) => (p.startsWith('```') ? `<pre>${escapeHtml(p.replace(/^```\w*\n?|```$/g, ''))}</pre>` : `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`))
    .join('\n');
}

/** Self-contained printable page: no scripts, no external CSS; remote images only if the reader opens them. */
export function shareToHtml(doc: ShareDoc): string {
  const body = doc.messages
    .map((m) => {
      const tools = m.tools
        .map(
          (t) =>
            `<details class="tool"><summary>${escapeHtml(t.name)} — ${escapeHtml(t.summary)} <span class="st">${escapeHtml(t.status)}</span></summary>${
              t.input ? `<div class="lbl">Input</div><pre>${escapeHtml(t.input)}</pre>` : ''
            }${t.output ? `<div class="lbl">Output</div><pre>${escapeHtml(t.output)}</pre>` : ''}</details>`,
        )
        .join('\n');
      const images = m.images
        .map((i) => {
          const src = safeImgSrc(i.src);
          return src ? `<figure><img src="${escapeHtml(src)}" alt="${escapeHtml(i.label ?? 'image')}">${i.label ? `<figcaption>${escapeHtml(i.label)}</figcaption>` : ''}</figure>` : '';
        })
        .join('\n');
      const sources = m.sources.length
        ? `<div class="sources"><div class="lbl">Sources</div>${m.sources
            .map((s) => {
              const href = safeHref(s.url);
              return `<span class="chip">${href ? `<a href="${escapeHtml(href)}">${escapeHtml(s.title)}</a>` : escapeHtml(s.title)} <small>${escapeHtml(s.domain)}</small></span>`;
            })
            .join(' ')}</div>`
        : '';
      const attachments = m.attachments.length
        ? `<div class="att">Attachments: ${m.attachments.map((a) => `<code>${escapeHtml(a.name)}</code>`).join(', ')}</div>`
        : '';
      return `<section class="msg ${m.role}"><header><b>${m.role === 'user' ? 'User' : 'Assistant'}</b> <time>${escapeHtml(localTime(m.time))}</time>${
        m.status ? ` <span class="st">${escapeHtml(m.status)}</span>` : ''
      }</header>${attachments}${paragraphs(m.text)}${tools}${images}${sources}</section>`;
    })
    .join('\n');
  const meta = [
    doc.createdAt ? `Created ${escapeHtml(localTime(doc.createdAt))}` : '',
    doc.updatedAt ? `Updated ${escapeHtml(localTime(doc.updatedAt))}` : '',
    `Exported ${escapeHtml(localTime(doc.exportedAt))}`,
  ]
    .filter(Boolean)
    .join(' · ');
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: https: http:; style-src 'unsafe-inline'">
<title>${escapeHtml(doc.title)}</title>
<style>
body{font:14px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1d1f21;background:#fff;max-width:860px;margin:24px auto;padding:0 20px}
h1{font-size:22px;margin:0 0 4px}.meta{color:#666;font-size:12px;margin-bottom:18px}
.msg{border-top:1px solid #e4e4e4;padding:12px 0}.msg header{font-size:12px;color:#666;margin-bottom:6px}.msg.user header b{color:#2f7d4f}
pre{background:#f5f5f2;border:1px solid #e4e4e4;border-radius:6px;padding:8px;white-space:pre-wrap;word-break:break-word;font:12px/1.45 Consolas,monospace}
.tool{margin:6px 0;font-size:12.5px}.tool summary{cursor:pointer;color:#444}.st{color:#888;font-size:11px}.lbl{font-size:11px;color:#888;margin-top:4px}
.chip{display:inline-block;border:1px solid #ddd;border-radius:12px;padding:1px 8px;margin:2px;font-size:12px}.chip small{color:#888}
img{max-width:100%;border-radius:6px}figure{margin:8px 0}figcaption{font-size:11px;color:#777}.att{font-size:12px;color:#555}
</style></head><body>
<h1>${escapeHtml(doc.title)}</h1><div class="meta">${meta}${doc.cwd ? ` · <code>${escapeHtml(doc.cwd)}</code>` : ''}</div>
${body}
</body></html>
`;
}

export function serializeShare(doc: ShareDoc, format: Exclude<ShareFormat, 'pdf'>): string {
  if (format === 'json') return shareToJson(doc);
  if (format === 'markdown') return shareToMarkdown(doc);
  return shareToHtml(doc);
}
