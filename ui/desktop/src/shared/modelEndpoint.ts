// Add model = an OpenAI-compatible Base URL + an API key. No provider presets: the model list
// comes from `{base}/models`, and the key only ever lives in the app vault (main process).

export type CheckResult = { ok: true; value: string } | { ok: false; error: string };

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Trims, drops trailing slashes and a pasted `/chat/completions` or `/models` tail. */
export function normalizeBaseUrl(raw: string): string {
  return raw
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(chat\/completions|completions|responses|messages|models)$/i, '')
    .replace(/\/+$/, '');
}

export function checkBaseUrl(raw: string): CheckResult {
  const value = normalizeBaseUrl(raw);
  if (!value) return { ok: false, error: 'Base URL is required' };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: 'Base URL must be a full address, for example https://api.example.com/v1' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, error: 'Base URL must start with http:// or https://' };
  }
  if (url.username || url.password) {
    return { ok: false, error: 'Put the key in the API key field, not in the URL' };
  }
  if (url.protocol === 'http:' && !LOCAL_HOSTS.has(url.hostname)) {
    return { ok: false, error: 'Use https:// for remote servers (plain http is allowed only for localhost)' };
  }
  return { ok: true, value };
}

/** S25-K: a server on this machine (Ollama, LM Studio, llama.cpp) may run without a key. */
export function isLocalBaseUrl(raw: string): boolean {
  try {
    return LOCAL_HOSTS.has(new URL(normalizeBaseUrl(raw)).hostname);
  } catch {
    return false;
  }
}

export type EndpointProtocol = 'openai' | 'openai-responses' | 'anthropic';

/** Headers for a direct call (Connect → /models) in the protocol's auth style; no key → none. */
export function authHeadersFor(protocol: EndpointProtocol, key: string | undefined): Record<string, string> {
  if (!key) return {};
  if (protocol === 'anthropic') return { 'x-api-key': key, 'anthropic-version': '2023-06-01' };
  return { Authorization: `Bearer ${key}` };
}

export function checkApiKey(raw: string): CheckResult {
  const value = raw.trim();
  if (!value) return { ok: false, error: 'API key is required' };
  if (/^bearer(\s|$)/i.test(value)) return { ok: false, error: 'Paste the key without the "Bearer" prefix' };
  if (/\s/.test(value)) return { ok: false, error: 'API key must not contain spaces or line breaks' };
  if (value.length < 8) return { ok: false, error: 'API key looks too short' };
  if (value.length > 1024) return { ok: false, error: 'API key looks too long' };
  return { ok: true, value };
}

export function checkModelId(raw: string): CheckResult {
  const value = raw.trim();
  if (!value) return { ok: false, error: 'Model ID is required' };
  if (value.length > 200 || /\s/.test(value)) return { ok: false, error: 'Model ID must be one word, as the server names it' };
  return { ok: true, value };
}

/**
 * Model ids from a `/models` answer: OpenAI `{data:[{id}]}`, `{models:[{id|name}]}`, or a bare array.
 * Embedding / image / audio-only entries are kept: servers label them inconsistently, the user picks.
 */
export function parseModelList(body: unknown): string[] {
  const pick = (item: unknown): string => {
    if (typeof item === 'string') return item;
    if (item && typeof item === 'object') {
      const o = item as Record<string, unknown>;
      const v = o.id ?? o.name ?? o.model;
      return typeof v === 'string' ? v : '';
    }
    return '';
  };
  let items: unknown[] = [];
  if (Array.isArray(body)) items = body;
  else if (body && typeof body === 'object') {
    const o = body as Record<string, unknown>;
    if (Array.isArray(o.data)) items = o.data;
    else if (Array.isArray(o.models)) items = o.models;
  }
  const ids = items.map(pick).map((s) => s.trim().replace(/^models\//, '')).filter((s) => s && !/\s/.test(s));
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b));
}

export interface ModelCapabilityHint {
  thinking?: boolean;
  vision?: boolean;
}

/**
 * S24-K: what a /models answer says about reasoning and image input. Only fields the endpoint
 * actually sent are used (OpenRouter-style architecture/supported_parameters, LiteLLM-style
 * supports_* flags, capabilities objects); a model with no such fields gets no hint.
 */
export function parseModelCapabilities(body: unknown): Record<string, ModelCapabilityHint> {
  let items: unknown[] = [];
  if (Array.isArray(body)) items = body;
  else if (body && typeof body === 'object') {
    const o = body as Record<string, unknown>;
    if (Array.isArray(o.data)) items = o.data;
    else if (Array.isArray(o.models)) items = o.models;
  }
  const out: Record<string, ModelCapabilityHint> = {};
  const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.toLowerCase()) : []);
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const rawId = o.id ?? o.name ?? o.model;
    if (typeof rawId !== 'string' || !rawId.trim()) continue;
    const id = rawId.trim().replace(/^models\//, '');
    const hint: ModelCapabilityHint = {};
    const arch = o.architecture && typeof o.architecture === 'object' ? (o.architecture as Record<string, unknown>) : undefined;
    const caps = o.capabilities;
    const capObj = caps && typeof caps === 'object' && !Array.isArray(caps) ? (caps as Record<string, unknown>) : undefined;
    const capList = strList(caps);
    const modalities = [...strList(arch?.input_modalities), ...strList(o.input_modalities), ...strList(o.modalities)];
    const params = strList(o.supported_parameters);
    if (modalities.length > 0) hint.vision = modalities.includes('image');
    if (typeof o.supports_vision === 'boolean') hint.vision = o.supports_vision;
    if (typeof capObj?.vision === 'boolean') hint.vision = capObj.vision;
    if (capList.includes('vision')) hint.vision = true;
    if (params.length > 0) hint.thinking = params.includes('reasoning') || params.includes('include_reasoning');
    if (typeof o.reasoning === 'boolean') hint.thinking = o.reasoning;
    if (typeof o.supports_reasoning === 'boolean') hint.thinking = o.supports_reasoning;
    if (typeof capObj?.reasoning === 'boolean') hint.thinking = capObj.reasoning;
    if (typeof capObj?.thinking === 'boolean') hint.thinking = capObj.thinking;
    if (capList.includes('thinking') || capList.includes('reasoning')) hint.thinking = true;
    if (hint.thinking !== undefined || hint.vision !== undefined) out[id] = hint;
  }
  return out;
}

/** What the UI may show of a key: never more than the last four characters. */
export function maskKey(key: string | undefined | null): string {
  const k = (key ?? '').trim();
  if (!k) return '';
  return k.length <= 8 ? '••••••••' : `••••••••${k.slice(-4)}`;
}

/** Host part shown in the model list, e.g. "api.example.com" or "localhost:11434". */
export function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl;
  }
}

/** Joins the user's Base URL with a path below it (`chat/completions`, `models`). */
export function upstreamUrl(baseUrl: string, rest: string): string {
  const base = normalizeBaseUrl(baseUrl);
  const tail = rest.replace(/^\/+/, '');
  return tail ? `${base}/${tail}` : base;
}

export type ModelCapability = 'tools' | 'vision' | 'streaming' | 'thinking';

/** S24-K: applies thinking/vision switches to a capability list; undefined keeps the stored value. */
export function capabilitiesFrom(
  current: readonly ModelCapability[],
  wanted: { thinking?: boolean; vision?: boolean },
): ModelCapability[] {
  const set = new Set<ModelCapability>(current);
  if (wanted.thinking !== undefined) {
    if (wanted.thinking) set.add('thinking');
    else set.delete('thinking');
  }
  if (wanted.vision !== undefined) {
    if (wanted.vision) set.add('vision');
    else set.delete('vision');
  }
  const order: ModelCapability[] = ['tools', 'streaming', 'thinking', 'vision'];
  return order.filter((c) => set.has(c));
}
