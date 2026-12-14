export const BROWSER_MAX_TABS = 5;
export const BROWSER_PARTITION = 'persist:skein-inapp-browser';
export const BROWSER_BLANK_URL = 'about:blank';
export const BROWSER_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export interface BrowserTabDto {
  id: string;
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  error: string | null;
  favicon?: string;
  createdAt: number;
  lastActiveAt: number;
}

export interface BrowserAgentAction {
  tool: string;
  summary: string;
  at: number;
}

export interface BrowserStateSnapshot {
  open: boolean;
  tabs: BrowserTabDto[];
  activeTabId: string | null;
  agentBusy: boolean;
  lastAction: BrowserAgentAction | null;
  takeoverActive: boolean;
  allowAgent: boolean;
  useForLinks: boolean;
  allowDownloads: boolean;
}

export interface BrowserBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BrowserSnapshotElement {
  ref: string;
  tag: string;
  role: string;
  name: string;
  text: string;
  type?: string;
  value?: string;
  href?: string;
  placeholder?: string;
  disabled?: boolean;
  checked?: boolean;
}

export interface BrowserSnapshotResult {
  tabId: string;
  url: string;
  title: string;
  generation: number;
  elements: BrowserSnapshotElement[];
  textPreview: string;
}

export interface BrowserReadResult {
  tabId: string;
  url: string;
  title: string;
  format: 'text' | 'markdown';
  content: string;
}

export interface BrowserActionResult {
  ok: boolean;
  tabId: string;
  url: string;
  title: string;
  message: string;
}

export interface BrowserScreenshotResult {
  ok: boolean;
  tabId: string;
  url: string;
  title: string;
  path: string;
  name: string;
  width: number;
  height: number;
}

export type BrowserEvent =
  | { kind: 'download-blocked'; filename: string; url: string }
  | { kind: 'download-saved'; filename: string; path: string; url: string }
  | { kind: 'external-scheme'; url: string; scheme: string; confirmed: boolean }
  | { kind: 'screenshot-saved'; path: string; name: string; sessionId: string; tabId: string; url: string }
  | { kind: 'agent-action'; tool: string; summary: string; tabId?: string; url?: string }
  | { kind: 'navigation-blocked'; url: string; reason: string };

export type UrlValidationResult =
  | { ok: true; url: string }
  | {
      ok: false;
      code: 'empty' | 'file-forbidden' | 'scheme-forbidden' | 'external-scheme' | 'invalid';
      scheme?: string;
      error: string;
    };

const FORBIDDEN_SCHEMES = new Set([
  'file',
  'javascript',
  'data',
  'vbscript',
  'chrome',
  'devtools',
  'skein-preview',
  'blob',
  'view-source',
  'filesystem',
  'about',
]);

const WINDOWS_DRIVE_RE = /^[a-zA-Z]:[\\/]/;
const UNC_PATH_RE = /^\\\\/;
const SCHEME_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$/;
const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#].*)?$/i;
const BARE_DOMAIN_RE = /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+(:\d+)?([/?#].*)?$/;

export function isExternalAppScheme(rawUrl: string): string | null {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed || WINDOWS_DRIVE_RE.test(trimmed)) return null;
  if (LOCAL_HOST_RE.test(trimmed) || BARE_DOMAIN_RE.test(trimmed)) return null;
  const match = SCHEME_RE.exec(trimmed);
  if (!match) return null;
  const scheme = match[1].toLowerCase();
  if (scheme === 'http' || scheme === 'https' || FORBIDDEN_SCHEMES.has(scheme)) {
    return null;
  }
  return scheme;
}

export function validateBrowserUrl(
  raw: string,
  opts: { allowBlank?: boolean; normalizeAddressBar?: boolean } = {},
): UrlValidationResult {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) {
    return { ok: false, code: 'empty', error: 'URL cannot be empty.' };
  }

  if (opts.allowBlank && trimmed.toLowerCase() === BROWSER_BLANK_URL) {
    return { ok: true, url: BROWSER_BLANK_URL };
  }

  if (WINDOWS_DRIVE_RE.test(trimmed) || UNC_PATH_RE.test(trimmed) || /^file:/i.test(trimmed)) {
    return {
      ok: false,
      code: 'file-forbidden',
      scheme: 'file',
      error: 'file:// and local file paths are forbidden in the built-in browser. Use Preview for local files.',
    };
  }

  let candidate = trimmed;
  if (LOCAL_HOST_RE.test(trimmed)) {
    if (!opts.normalizeAddressBar) {
      return {
        ok: false,
        code: 'invalid',
        error: `Invalid URL "${trimmed}". Include http:// or https://.`,
      };
    }
    candidate = `http://${trimmed}`;
  } else if (BARE_DOMAIN_RE.test(trimmed)) {
    if (!opts.normalizeAddressBar) {
      return {
        ok: false,
        code: 'invalid',
        error: `Invalid URL "${trimmed}". Include http:// or https://.`,
      };
    }
    candidate = `https://${trimmed}`;
  } else {
    const schemeMatch = SCHEME_RE.exec(trimmed);
    if (schemeMatch) {
      const scheme = schemeMatch[1].toLowerCase();
      if (FORBIDDEN_SCHEMES.has(scheme)) {
        return {
          ok: false,
          code: 'scheme-forbidden',
          scheme,
          error: `URL scheme "${scheme}:" is not allowed in the built-in browser. Only http:// and https:// are permitted.`,
        };
      }
      if (scheme !== 'http' && scheme !== 'https') {
        return {
          ok: false,
          code: 'external-scheme',
          scheme,
          error: `External scheme "${scheme}:" requires confirmation to open outside the built-in browser.`,
        };
      }
    } else {
      return {
        ok: false,
        code: 'invalid',
        error: `Invalid URL "${trimmed}". Enter a valid http:// or https:// address.`,
      };
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        ok: false,
        code: 'scheme-forbidden',
        scheme: parsed.protocol.replace(/:$/, ''),
        error: `URL protocol "${parsed.protocol}" is not allowed.`,
      };
    }
    if (!parsed.hostname) {
      return { ok: false, code: 'invalid', error: 'URL must include a hostname.' };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return {
      ok: false,
      code: 'invalid',
      error: `Invalid URL "${trimmed}".`,
    };
  }
}

export function sanitizeDownloadFilename(rawName: string): string {
  const leaf = String(rawName ?? '').split(/[\\/]/).pop() ?? '';
  const noCtrl = Array.from(leaf, (ch) => (ch.charCodeAt(0) < 32 ? '_' : ch)).join('');
  const base = noCtrl
    .replace(/[<>:"/\\|?*]+/g, '_')
    .replace(/^\.+/, '')
    .trim();
  if (!base || base === '.' || base === '..') {
    return 'download.bin';
  }
  return base.slice(0, 120);
}

export function formatSnapshotForAgent(snap: BrowserSnapshotResult): string {
  const lines: string[] = [
    `Page: ${snap.title || '(untitled)'}`,
    `URL: ${snap.url}`,
    `Snapshot generation: ${snap.generation}`,
    '',
    `Interactive elements (${snap.elements.length}):`,
  ];
  if (snap.elements.length === 0) {
    lines.push('  (no interactive elements found)');
  } else {
    for (const el of snap.elements) {
      const attrs: string[] = [];
      if (el.type) attrs.push(`type=${el.type}`);
      if (el.disabled) attrs.push('disabled');
      if (typeof el.checked === 'boolean') attrs.push(`checked=${el.checked}`);
      if (el.value) attrs.push(`value=${JSON.stringify(el.value.slice(0, 60))}`);
      else if (el.placeholder) attrs.push(`placeholder=${JSON.stringify(el.placeholder.slice(0, 40))}`);
      if (el.href) attrs.push(`href=${el.href.slice(0, 100)}`);
      const label = (el.name || el.text || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      const suffix = attrs.length > 0 ? ` (${attrs.join(', ')})` : '';
      lines.push(`  [${el.ref}] ${el.role || el.tag}${label ? ` "${label}"` : ''}${suffix}`);
    }
  }
  if (snap.textPreview.trim()) {
    lines.push('', 'Visible text excerpt:', snap.textPreview.trim().slice(0, 2000));
  }
  return lines.join('\n');
}
