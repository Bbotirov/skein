export declare const MAX_DIAGNOSTIC_ENTRIES: number;
export declare const MAX_DIAGNOSTIC_BYTES: number;
export declare const MAX_BODY_BYTES: number;

export declare function sanitizeUrl(rawUrl: string): string;
export declare function redactText(raw: unknown): string;

export interface DiagnosticsStore {
  enableNetwork(tabId: number, origin?: string): { ok: true; enabled: true };
  disableNetwork(tabId: number): { ok: true; enabled: false };
  isNetworkEnabled(tabId: number): boolean;
  onOriginChange(tabId: number, newOrigin: string): void;
  clearTab(tabId: number): void;
  recordNetwork(tabId: number, entry?: Record<string, unknown>): Record<string, unknown>;
  getNetwork(tabId: number, options?: { type?: string; limit?: number }): { entries: any[]; total: number; enabled: boolean };
  storeBody(
    tabId: number,
    requestId: string,
    options?: { body?: string; mimeType?: string; isBinary?: boolean; siteAllowedForBody?: boolean },
  ): { ok: boolean; truncated?: boolean; bytes?: number; reason?: string };
  getBody(tabId: number, requestId: string): { ok: boolean; body?: string; truncated?: boolean; mimeType?: string; reason?: string };
  recordConsole(tabId: number, entry?: Record<string, unknown>): Record<string, unknown>;
  getConsole(tabId: number, options?: { level?: string; limit?: number }): { entries: any[]; total: number };
  stats(tabId: number): { networkCount: number; consoleCount: number; bodyCount: number; totalBytes: number; enabled: boolean };
}

export declare function createDiagnosticsStore(options?: {
  maxEntries?: number;
  maxBytes?: number;
  maxBodyBytes?: number;
}): DiagnosticsStore;
