export type UsageTurnStatus = 'done' | 'error' | 'aborted';
export type UsageSource = 'chat' | 'automation';

export interface UsageRecord {
  id: string;
  at: string;
  sessionId: string;
  sessionTitle: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  status: UsageTurnStatus;
  source: UsageSource;
}

/** USD per one million tokens. */
export interface UsagePrice {
  inputPerMTok: number;
  outputPerMTok: number;
}

export type UsageRange = 'today' | '7d' | '30d' | 'all';

export interface UsageFilter {
  range?: UsageRange;
  model?: string;
  sessionId?: string;
}

export interface UsageAggregateRow {
  key: string;
  label: string;
  turns: number;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  costUsd: number | null;
}

export interface UsageReport {
  totals: Omit<UsageAggregateRow, 'key' | 'label'> & { pricedTurns: number };
  byDay: UsageAggregateRow[];
  bySession: UsageAggregateRow[];
  byModel: UsageAggregateRow[];
  models: string[];
  prices: Record<string, UsagePrice>;
  recordCount: number;
  filePath: string;
}

export function usageModelKey(provider: string, model: string): string {
  return `${provider}/${model}`;
}
