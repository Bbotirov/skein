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
}

/** Add model → Connect: list the models an OpenAI-compatible endpoint serves. */
export interface ModelConnectRequest {
  baseUrl: string;
  /** Omit when editing a saved model to reuse the key already in the vault. */
  apiKey?: string;
  providerId?: string;
}

export interface ValidationResult {
  ok: boolean;
  models: string[];
  message: string;
  statusCode?: number;
  /** Connected, but the endpoint has no usable /models list: ask for the Model ID by hand. */
  listUnavailable?: boolean;
}

export interface SaveModelInput {
  /** Set when editing an existing model. */
  providerId?: string;
  baseUrl: string;
  /** Required for a new model; omit on edit to keep the stored key. */
  apiKey?: string;
  model: string;
  label?: string;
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
