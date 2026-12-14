import type { TranscriptMessage } from './chat';
import { parseFileUri } from './dnd';
import { extractAbsolutePaths, filePathsOfToolInput, isVideoFile } from './filePreview';

/** Formats media playback time as `m:ss` or `h:mm:ss`, handling NaN/Infinity/negatives safely. */
export function formatMediaTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${m}:${pad(s)}`;
}

/** Clamps seek time inside `[0, duration]` when duration is known and finite. */
export function clampMediaTime(time: number, duration: number): number {
  if (!Number.isFinite(time) || time < 0) return 0;
  if (!Number.isFinite(duration) || duration <= 0) return time;
  return Math.min(duration, time);
}

function isAbsoluteAnyPath(p: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\') || p.startsWith('/');
}

function resolveMaybeRelativeVideoPath(raw: string, cwd?: string): string | null {
  const cleaned = raw.trim().replace(/^["'`(<]+|["'`)>.,;!?]+$/g, '');
  if (!cleaned || /^https?:\/\//i.test(cleaned)) return null;
  if (/^file:\/\//i.test(cleaned)) {
    const parsed = parseFileUri(cleaned);
    return parsed && isVideoFile(parsed) ? parsed : null;
  }
  if (isAbsoluteAnyPath(cleaned)) {
    return isVideoFile(cleaned) ? cleaned : null;
  }
  if (!cwd || !isVideoFile(cleaned)) return null;
  const sep = cwd.includes('\\') ? '\\' : '/';
  const rel = cleaned.replace(/^\.[\\/]/, '').replace(/[\\/]/g, sep);
  return `${cwd.replace(/[\\/]+$/, '')}${sep}${rel}`;
}

function normalizeVideoKey(p: string): string {
  const s = p.replace(/\\/g, '/');
  return /^[A-Za-z]:/.test(s) ? s.toLowerCase() : s;
}

const MD_LINK_RE = /!?\[[^\]]*\]\(([^)\r\n]+)\)/g;
const BACKTICK_RE = /`([^`\r\n]+)`/g;
const FILE_URI_RE = /file:\/\/[^\s"'<>()[\]{}`]+/gi;
const URL_STRIP_RE = /(?:https?|file):\/\/[^\s"'<>()[\]{}`]+/gi;
const WIN_ABS_STRIP_RE = /[A-Za-z]:[\\/][^\s"'`<>|*?\r\n]+/g;
const VIDEO_REL_RE = /(?:^|[\s"'`(])((?:\.[\\/])?(?:[A-Za-z0-9_.-]+[\\/])*[A-Za-z0-9_.-]+\.(?:mp4|webm|mov|m4v|mkv|ogv))(?=$|[\s"'`),.!?:;])/gi;

/** Extracts unique local video file paths mentioned in text (absolute, file://, markdown links, or relative with cwd). */
export function extractVideoPathsFromText(text: string, cwd?: string): string[] {
  if (!text) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (candidate: string | null) => {
    if (!candidate) return;
    const key = normalizeVideoKey(candidate);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(candidate);
  };

  const withoutUrls = text.replace(URL_STRIP_RE, ' ');
  for (const abs of extractAbsolutePaths(withoutUrls, !/^[A-Za-z]:/.test(cwd ?? ''))) {
    if (isVideoFile(abs)) add(abs);
  }
  for (const m of text.matchAll(FILE_URI_RE)) {
    add(resolveMaybeRelativeVideoPath(m[0], cwd));
  }
  for (const m of text.matchAll(MD_LINK_RE)) {
    const target = m[1].trim().split(/\s+/)[0] ?? '';
    add(resolveMaybeRelativeVideoPath(target, cwd));
  }
  for (const m of withoutUrls.matchAll(BACKTICK_RE)) {
    add(resolveMaybeRelativeVideoPath(m[1], cwd));
  }
  if (cwd) {
    const withoutAbs = withoutUrls.replace(WIN_ABS_STRIP_RE, ' ');
    for (const m of withoutAbs.matchAll(VIDEO_REL_RE)) {
      add(resolveMaybeRelativeVideoPath(m[1], cwd));
    }
  }
  return out;
}

/** Collects unique local video paths produced or referenced inside a transcript message. */
export function collectMessageVideoPaths(message: TranscriptMessage, cwd?: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (candidate: string | undefined | null) => {
    if (!candidate) return;
    const resolved = resolveMaybeRelativeVideoPath(candidate, cwd);
    if (!resolved) return;
    const key = normalizeVideoKey(resolved);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(resolved);
  };

  for (const att of message.attachments ?? []) {
    if ((att.kind === 'video' || isVideoFile(att.name, att.mimeType)) && att.path) {
      add(att.path);
    }
  }

  for (const block of message.blocks) {
    if (block.type === 'text') {
      for (const p of extractVideoPathsFromText(block.text, cwd)) add(p);
    } else if (block.type === 'tool_group') {
      for (const tool of block.tools) {
        if (tool.status === 'aborted') continue;
        if (tool.artifactPath) add(tool.artifactPath);
        for (const p of filePathsOfToolInput(tool.input, 12)) add(p);
        if (tool.output) {
          for (const p of extractVideoPathsFromText(tool.output, cwd)) add(p);
        }
      }
    }
  }
  return out;
}
