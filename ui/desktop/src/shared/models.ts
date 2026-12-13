import type { ThinkingEffort } from './settings';

export interface ModelDescriptor {
  id: string;
  name: string;
  providerId: string;
  providerName: string;
  providerColor: string;
  isDefault: boolean;
  isNew?: boolean;
  badgeText?: string;
  rateLabel: string;
  maxContextWindow: number;
  defaultContextWindow: number;
  supportsThinking: boolean;
  defaultThinking: boolean;
  defaultEffort: ThinkingEffort;
  capabilities: Array<'tools' | 'vision' | 'streaming' | 'thinking'>;
  inputPricePer1M?: number;
  outputPricePer1M?: number;
}

/** What the renderer may see of a user-added model endpoint: never the key itself. */
export interface SafeProviderView {
  id: string;
  label: string;
  baseUrl: string;
  host: string;
  /** Masked key ("••••••••abcd") or '' when no key is stored. */
  maskedKey: string;
  hasKey: boolean;
  keySource: 'vault' | 'env' | 'none';
  models: string[];
  /** S25-K: wire protocol goose speaks to this endpoint. */
  protocol: 'openai' | 'openai-responses' | 'anthropic';
  /** S25-K: a local server saved without a key. */
  noKey: boolean;
}

/** Add model → Connect: list the models an OpenAI-compatible endpoint serves. */
export interface ModelConnectRequest {
  baseUrl: string;
  /** Omit when editing a saved model to reuse the key already in the vault. */
  apiKey?: string;
  providerId?: string;
  /** S25-K: default 'openai'. */
  protocol?: 'openai' | 'openai-responses' | 'anthropic';
  /** S25-K: a localhost server that takes no key. */
  noKey?: boolean;
}

export interface ValidationResult {
  ok: boolean;
  models: string[];
  message: string;
  statusCode?: number;
  /** Connected, but the endpoint has no usable /models list: ask for the Model ID by hand. */
  listUnavailable?: boolean;
  /** S24-K: reasoning/vision as the /models answer reported them, per model id. */
  capabilities?: Record<string, { thinking?: boolean; vision?: boolean }>;
}

export interface SaveModelInput {
  /** Set when editing an existing model. */
  providerId?: string;
  baseUrl: string;
  /** Required for a new model; omit on edit to keep the stored key. */
  apiKey?: string;
  model: string;
  label?: string;
  /** S20-I: tokens; omitted on edit keeps the stored value, on add means 128k. */
  contextWindow?: number;
  /** S24-K: omitted on edit keeps the stored capabilities. */
  thinking?: boolean;
  vision?: boolean;
  /** S25-K: omitted keeps the stored protocol (new model: 'openai'). */
  protocol?: 'openai' | 'openai-responses' | 'anthropic';
  /** S25-K: save a localhost model without a key (authType none). */
  noKey?: boolean;
}

export const EFFORT_LABELS: Record<ThinkingEffort, string> = {
  off: 'Off',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  max: 'Max',
};

export function formatContextMark(tokens: number): string {
  if (tokens >= 1000000) return `${Math.round(tokens / 1000000)}M`;
  return `${Math.round(tokens / 1000)}K`;
}

// ---------------------------------------------------------------------------
// S20-I. Context window of a user-added model. goose reads it from the custom provider file
// (`context_limit`) and compacts the conversation at 80% of it.
// ---------------------------------------------------------------------------
export const DEFAULT_CONTEXT_WINDOW = 128000;
export const MIN_CONTEXT_WINDOW = 8000;
export const MAX_CONTEXT_WINDOW = 2000000;
/** goose's default auto-compaction threshold (GOOSE_AUTO_COMPACT_THRESHOLD, not overridden by Skein). */
export const AUTO_COMPACT_RATIO = 0.8;
/** Presets offered next to Custom; Auto means the default 128k. */
export const CONTEXT_WINDOW_PRESETS = [128000, 200000, 256000, 400000, 1000000] as const;

export type ContextWindowCheck = { ok: true; value: number } | { ok: false; error: string };

/** Custom value typed in thousands of tokens (e.g. "300" → 300 000), 8k…2M. */
export function checkContextWindowThousands(input: string | number): ContextWindowCheck {
  const raw = typeof input === 'number' ? String(input) : input.trim();
  if (!/^\d+$/.test(raw)) return { ok: false, error: 'Enter a whole number of thousands of tokens (8–2000)' };
  return checkContextWindow(Number(raw) * 1000);
}

export function checkContextWindow(tokens: number): ContextWindowCheck {
  if (!Number.isInteger(tokens)) return { ok: false, error: 'The context window must be a whole number of tokens' };
  if (tokens < MIN_CONTEXT_WINDOW) return { ok: false, error: 'The context window must be at least 8k tokens' };
  if (tokens > MAX_CONTEXT_WINDOW) return { ok: false, error: 'The context window must be at most 2M tokens' };
  return { ok: true, value: tokens };
}

/** Stored values from older versions (missing, zero, out of range) become 128k, valid ones stay. */
export function normalizeContextWindow(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_CONTEXT_WINDOW;
  const rounded = Math.round(value);
  return checkContextWindow(rounded).ok ? rounded : DEFAULT_CONTEXT_WINDOW;
}

/** Tokens at which goose compacts the conversation. */
export function autoCompactAt(windowTokens: number): number {
  return Math.round(windowTokens * AUTO_COMPACT_RATIO);
}

/** "≈ 320k" style label: thousands with a k, millions with an M. */
export function formatTokensShort(tokens: number): string {
  if (tokens >= 1000000) {
    const m = tokens / 1000000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  return `${Math.round(tokens / 1000)}k`;
}

/** The context window of a model id (`<provider>::<model>`), or the default for unknown ids. */
export function contextWindowForModel(
  modelId: string | undefined,
  customModels: ReadonlyArray<{ id: string; contextWindow?: number }>,
): number {
  const cm = modelId ? customModels.find((m) => m.id === modelId) : undefined;
  return normalizeContextWindow(cm?.contextWindow);
}

export interface ModelPricingRate {
  inputPer1M: number;
  outputPer1M: number;
}

/** Built-in reference USD pricing catalog ($ per 1M input/output tokens) for well-known model prefixes. */
export const MODEL_PRICING_CATALOG: ReadonlyArray<{ prefix: string; rate: ModelPricingRate }> = [
  { prefix: 'gpt-4o-mini', rate: { inputPer1M: 0.15, outputPer1M: 0.6 } },
  { prefix: 'gpt-4o', rate: { inputPer1M: 2.5, outputPer1M: 10 } },
  { prefix: 'gpt-4.1-mini', rate: { inputPer1M: 0.4, outputPer1M: 1.6 } },
  { prefix: 'gpt-4.1', rate: { inputPer1M: 2.0, outputPer1M: 8.0 } },
  { prefix: 'o3-mini', rate: { inputPer1M: 1.1, outputPer1M: 4.4 } },
  { prefix: 'claude-3-5-haiku', rate: { inputPer1M: 0.8, outputPer1M: 4.0 } },
  { prefix: 'claude-3-5-sonnet', rate: { inputPer1M: 3.0, outputPer1M: 15.0 } },
  { prefix: 'claude-3-7-sonnet', rate: { inputPer1M: 3.0, outputPer1M: 15.0 } },
  { prefix: 'claude-sonnet-4', rate: { inputPer1M: 3.0, outputPer1M: 15.0 } },
  { prefix: 'claude-opus-4', rate: { inputPer1M: 15.0, outputPer1M: 75.0 } },
  { prefix: 'gemini-2.5-flash', rate: { inputPer1M: 0.15, outputPer1M: 0.6 } },
  { prefix: 'gemini-2.5-pro', rate: { inputPer1M: 1.25, outputPer1M: 10.0 } },
  { prefix: 'deepseek-chat', rate: { inputPer1M: 0.27, outputPer1M: 1.1 } },
  { prefix: 'deepseek-reasoner', rate: { inputPer1M: 0.55, outputPer1M: 2.19 } },
  { prefix: 'deepseek-v4', rate: { inputPer1M: 0.27, outputPer1M: 1.1 } },
  { prefix: 'qwen-2.5', rate: { inputPer1M: 0.3, outputPer1M: 0.9 } },
];

/** Looks up reference USD pricing for `<provider>::<model>` or bare model IDs using longest prefix match. */
export function lookupModelPricing(modelId: string | undefined): ModelPricingRate | null {
  if (!modelId) return null;
  const bare = modelId.includes('::') ? modelId.split('::').slice(1).join('::') : modelId;
  const lower = bare.trim().toLowerCase();
  if (!lower) return null;
  let best: { len: number; rate: ModelPricingRate } | null = null;
  for (const entry of MODEL_PRICING_CATALOG) {
    if (lower.includes(entry.prefix) && (!best || entry.prefix.length > best.len)) {
      best = { len: entry.prefix.length, rate: entry.rate };
    }
  }
  return best ? best.rate : null;
}
