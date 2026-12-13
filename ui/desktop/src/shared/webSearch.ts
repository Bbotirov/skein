// S25: Settings → Web search. Keys are kept in the vault and reach the web-search extension through env_keys.
export type WebSearchProvider = 'auto' | 'duckduckgo' | 'brave' | 'tavily';

export interface WebSearchStatus {
  provider: WebSearchProvider;
  vaultAvailable: boolean;
  /** Whether a key is stored in the vault (never the key itself). */
  keys: { brave: boolean; tavily: boolean };
  /** Key names config.yaml passes to the web-search extension (env_keys). */
  envKeysInConfig: string[];
  /** A key changed after the engine started: tasks see it after an engine restart. */
  restartPending: boolean;
  canRestart: boolean;
}

export interface WebSearchTestResult {
  ok: boolean;
  engine: string | null;
  count: number;
  ms: number;
  /** First lines of the answer, secrets redacted. */
  sample: string;
}
