// Per-tab diagnostics ring buffers (network metadata, opt-in sanitized response bodies, console/stack).
// Pure module (no chrome.* dependencies). Never writes bodies into logs or chat history.

export const MAX_DIAGNOSTIC_ENTRIES = 200;
export const MAX_DIAGNOSTIC_BYTES = 2 * 1024 * 1024;
export const MAX_BODY_BYTES = 64 * 1024;

const SECRET_QUERY_RE = /^(token|access_token|refresh_token|id_token|api_key|apikey|key|secret|password|pass|pwd|auth|authorization|cookie|session|sid|sig|signature|code|otp)$/i;
const TEXT_MIME_RE = /^(text\/|application\/(json|xml|javascript|x-www-form-urlencoded|problem\+json))/i;
const SENSITIVE_BODY_RE = /(password|passwd|secret|api_?key|access_?token|refresh_?token|cookie|set-cookie|authorization|bearer\s+)/i;

export function sanitizeUrl(rawUrl) {
  const input = String(rawUrl || '');
  if (!input) return '';
  try {
    const u = new URL(input);
    for (const key of [...u.searchParams.keys()]) {
      if (SECRET_QUERY_RE.test(key)) u.searchParams.set(key, '[redacted]');
    }
    u.hash = '';
    return u.toString();
  } catch {
    return input.replace(/([?&](?:token|key|api_key|code|auth|password|sig)=)[^&#]*/gi, '$1[redacted]').split('#')[0];
  }
}

export function redactText(raw) {
  let text = String(raw ?? '');
  if (!text) return '';
  text = text.replace(/Bearer\s+[A-Za-z0-9._~+/=-]{6,}/gi, 'Bearer [redacted]');
  text = text.replace(/((?:authorization|cookie|set-cookie)\s*:\s*)[^\r\n]+/gi, '$1[redacted]');
  text = text.replace(/("(?:password|token|access_token|refresh_token|api_?key|secret|cookie|authorization)"\s*:\s*")[^"]*(")/gi, '$1[redacted]$2');
  text = text.replace(/\b(sk-[A-Za-z0-9_-]{10,}|ghp_[A-Za-z0-9]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g, '[redacted]');
  text = text.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[redacted-email]');
  return text;
}

function byteLength(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(str || '')).byteLength;
  return String(str || '').length;
}

function clipUtf8(str, maxBytes) {
  const s = String(str || '');
  if (byteLength(s) <= maxBytes) return { text: s, truncated: false };
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (byteLength(s.slice(0, mid)) <= maxBytes) lo = mid;
    else hi = mid - 1;
  }
  return { text: s.slice(0, lo), truncated: true };
}

export function createDiagnosticsStore({
  maxEntries = MAX_DIAGNOSTIC_ENTRIES,
  maxBytes = MAX_DIAGNOSTIC_BYTES,
  maxBodyBytes = MAX_BODY_BYTES,
} = {}) {
  /** @type {Map<number, { enabled: boolean, origin: string, network: any[], console: any[], bodies: Map<string, any>, evictedBodies: Set<string>, totalBytes: number }>} */
  const tabs = new Map();

  function ensure(tabId) {
    const id = Number(tabId);
    let bucket = tabs.get(id);
    if (!bucket) {
      bucket = {
        enabled: false,
        origin: '',
        network: [],
        console: [],
        bodies: new Map(),
        evictedBodies: new Set(),
        totalBytes: 0,
      };
      tabs.set(id, bucket);
    }
    return bucket;
  }

  function evictOverflow(bucket) {
    while (bucket.network.length > maxEntries || (bucket.totalBytes > maxBytes && bucket.network.length > 0)) {
      const removed = bucket.network.shift();
      bucket.totalBytes = Math.max(0, bucket.totalBytes - (removed?._bytes || 0));
      if (removed?.requestId && bucket.bodies.has(removed.requestId)) {
        const bodyEntry = bucket.bodies.get(removed.requestId);
        bucket.totalBytes = Math.max(0, bucket.totalBytes - (bodyEntry?._bytes || 0));
        bucket.bodies.delete(removed.requestId);
        bucket.evictedBodies.add(removed.requestId);
      }
    }
    while (bucket.console.length > maxEntries) {
      const removed = bucket.console.shift();
      bucket.totalBytes = Math.max(0, bucket.totalBytes - (removed?._bytes || 0));
    }
  }

  return {
    enableNetwork(tabId, origin = '') {
      const bucket = ensure(tabId);
      bucket.enabled = true;
      if (origin) bucket.origin = String(origin);
      return { ok: true, enabled: true };
    },
    disableNetwork(tabId) {
      const bucket = ensure(tabId);
      bucket.enabled = false;
      return { ok: true, enabled: false };
    },
    isNetworkEnabled(tabId) {
      return Boolean(tabs.get(Number(tabId))?.enabled);
    },
    onOriginChange(tabId, newOrigin) {
      const id = Number(tabId);
      const bucket = tabs.get(id);
      if (!bucket) return;
      if (bucket.origin && newOrigin && bucket.origin !== newOrigin) {
        tabs.delete(id);
      } else if (newOrigin) {
        bucket.origin = String(newOrigin);
      }
    },
    clearTab(tabId) {
      tabs.delete(Number(tabId));
    },
    recordNetwork(tabId, entry = {}) {
      const bucket = ensure(tabId);
      const safe = {
        requestId: String(entry.requestId || ''),
        method: String(entry.method || 'GET').toUpperCase(),
        url: sanitizeUrl(entry.url || ''),
        status: entry.status ?? null,
        mimeType: String(entry.mimeType || '').slice(0, 120),
        type: String(entry.type || 'other').toLowerCase(),
        durationMs: typeof entry.durationMs === 'number' ? Math.round(entry.durationMs) : null,
        at: Number(entry.at) || Date.now(),
      };
      const bytes = byteLength(JSON.stringify(safe));
      safe._bytes = bytes;
      bucket.network.push(safe);
      bucket.totalBytes += bytes;
      evictOverflow(bucket);
      return { ...safe, _bytes: undefined };
    },
    getNetwork(tabId, { type = '', limit = 60 } = {}) {
      const bucket = tabs.get(Number(tabId));
      if (!bucket) return { entries: [], total: 0, enabled: false };
      const filterType = String(type || '').toLowerCase();
      let list = bucket.network;
      if (filterType && filterType !== 'all') {
        list = list.filter((e) => e.type === filterType);
      }
      const cap = Math.max(1, Math.min(Number(limit) || 60, maxEntries));
      const entries = list.slice(-cap).map(({ _bytes, ...rest }) => rest);
      return { entries, total: bucket.network.length, enabled: bucket.enabled };
    },
    storeBody(tabId, requestId, { body = '', mimeType = '', isBinary = false, siteAllowedForBody = false } = {}) {
      const bucket = ensure(tabId);
      const id = String(requestId || '');
      if (!id) return { ok: false, reason: 'missing-request-id' };
      if (!siteAllowedForBody) return { ok: false, reason: 'consent-required' };
      if (isBinary || (mimeType && !TEXT_MIME_RE.test(mimeType))) return { ok: false, reason: 'binary-skipped' };
      const rawText = String(body ?? '');
      if (SENSITIVE_BODY_RE.test(rawText) && /"password"|"access_token"|"cookie"|authorization:/i.test(rawText)) {
        // Still redact before storing, never store raw credentials.
      }
      const redacted = redactText(rawText);
      const clipped = clipUtf8(redacted, maxBodyBytes);
      const bytes = byteLength(clipped.text);
      const prev = bucket.bodies.get(id);
      if (prev) bucket.totalBytes = Math.max(0, bucket.totalBytes - (prev._bytes || 0));
      bucket.bodies.set(id, {
        body: clipped.text,
        truncated: clipped.truncated,
        mimeType: String(mimeType || '').slice(0, 120),
        _bytes: bytes,
      });
      bucket.totalBytes += bytes;
      evictOverflow(bucket);
      return { ok: true, truncated: clipped.truncated, bytes };
    },
    getBody(tabId, requestId) {
      const bucket = tabs.get(Number(tabId));
      const id = String(requestId || '');
      if (!bucket) return { ok: false, reason: 'unavailable' };
      if (bucket.evictedBodies.has(id)) return { ok: false, reason: 'evicted' };
      const entry = bucket.bodies.get(id);
      if (!entry) return { ok: false, reason: 'unavailable' };
      return { ok: true, body: entry.body, truncated: entry.truncated, mimeType: entry.mimeType };
    },
    recordConsole(tabId, entry = {}) {
      const bucket = ensure(tabId);
      const safe = {
        level: String(entry.level || 'log').toLowerCase(),
        at: Number(entry.at) || Date.now(),
        text: redactText(entry.text || '').slice(0, 2000),
        stack: entry.stack ? redactText(entry.stack).slice(0, 4000) : '',
      };
      const bytes = byteLength(JSON.stringify(safe));
      safe._bytes = bytes;
      bucket.console.push(safe);
      bucket.totalBytes += bytes;
      evictOverflow(bucket);
      return { ...safe, _bytes: undefined };
    },
    getConsole(tabId, { level = '', limit = 60 } = {}) {
      const bucket = tabs.get(Number(tabId));
      if (!bucket) return { entries: [], total: 0 };
      const filterLevel = String(level || '').toLowerCase();
      let list = bucket.console;
      if (filterLevel && filterLevel !== 'all') {
        list = list.filter((e) => e.level === filterLevel);
      }
      const cap = Math.max(1, Math.min(Number(limit) || 60, maxEntries));
      const entries = list.slice(-cap).map(({ _bytes, ...rest }) => rest);
      return { entries, total: bucket.console.length };
    },
    stats(tabId) {
      const bucket = tabs.get(Number(tabId));
      if (!bucket) return { networkCount: 0, consoleCount: 0, bodyCount: 0, totalBytes: 0, enabled: false };
      return {
        networkCount: bucket.network.length,
        consoleCount: bucket.console.length,
        bodyCount: bucket.bodies.size,
        totalBytes: bucket.totalBytes,
        enabled: bucket.enabled,
      };
    },
  };
}
