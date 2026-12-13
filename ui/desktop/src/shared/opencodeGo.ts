export const OPENCODE_GO_BASE_URL = 'https://opencode.ai/inference/go';

export const OPENCODE_GO_SUGGESTED_MODELS = [
  'deepseek-v4.1-flash',
  'glm-5.3',
] as const;

/**
 * True ONLY for the OpenCode Go endpoint (`https://opencode.ai/inference/go/*`).
 * When `allowLoopbackE2E` is true (only set under `QODER_E2E=1`), loopback mock
 * servers mounted at `/inference/go/*` match too so the full proxy path runs in E2E.
 */
export function isOpenCodeGoUrl(
  url: URL,
  opts?: { allowLoopbackE2E?: boolean },
): boolean {
  const host = url.hostname.toLowerCase();
  const isGoHost =
    host === 'opencode.ai' ||
    (Boolean(opts?.allowLoopbackE2E) && (host === '127.0.0.1' || host === 'localhost'));
  if (!isGoHost) return false;
  return /^\/inference\/go(\/|$)/i.test(url.pathname);
}

/** UI helper for recognizing OpenCode Go base URLs typed in Add Model. */
export function isOpenCodeGoBaseInput(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    return u.hostname.toLowerCase() === 'opencode.ai' && /^\/inference\/go(\/|$)/i.test(u.pathname);
  } catch {
    return false;
  }
}

/**
 * Maps standard protocol request paths (`chat/completions`, `responses`, `v1/messages`, `models`,
 * `v1/models`) to OpenCode Go's multi-protocol sub-routes when baseUrl ends at `/inference/go`.
 */
export function resolveOpenCodeGoPath(baseUrl: string, rest: string): string | null {
  let pathname: string;
  try {
    pathname = new URL(baseUrl.trim()).pathname.replace(/\/+$/, '').toLowerCase();
  } catch {
    return null;
  }
  if (pathname !== '/inference/go') return null;
  const tail = rest.replace(/^\/+/, '').toLowerCase();
  switch (tail) {
    case 'chat/completions':
      return 'openai/v1/chat/completions';
    case 'responses':
      return 'openai/v1/responses';
    case 'v1/messages':
      return 'anthropic/v1/messages';
    case 'models':
      return 'openai/v1/models';
    case 'v1/models':
      return 'anthropic/v1/models';
    default:
      return null;
  }
}
