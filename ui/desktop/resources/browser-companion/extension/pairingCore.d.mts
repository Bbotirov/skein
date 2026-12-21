export declare const RELAY_TOKEN_KEY: string;
export declare const PAIRED_AT_KEY: string;
export declare const LEGACY_TOKEN_PREFIX: string;

export interface StoredTokenSelection {
  token: string;
  source: 'stable' | 'legacy' | 'none';
  migrateFrom: string | null;
}

export declare function legacyTokenKeys(storage: Record<string, unknown> | null | undefined): string[];
export declare function selectStoredToken(
  storage: Record<string, unknown> | null | undefined,
  client: { id?: string; port?: number } | null | undefined,
): StoredTokenSelection;
export declare function pairStorageValues(token: string, now?: number): Record<string, string | number>;
export declare function migratedStorageValues(token: string, legacyKey: string | null | undefined): Record<string, string>;
export declare function clearPairingStorageValues(storage: Record<string, unknown> | null | undefined): Record<string, string | number>;
export declare function hasStoredToken(storage: Record<string, unknown> | null | undefined): boolean;
export declare function offlineConnectionState(options: { revoked?: boolean; paired?: boolean }): string;
export interface NativeClient {
  id: string;
  port: number;
  name?: string;
}
export declare function pairTarget(current: NativeClient | null | undefined, typedPort?: number): NativeClient | null;
export declare function selectNativeClient(options: {
  clients?: NativeClient[];
  current?: NativeClient | null;
  live?: boolean;
}): NativeClient | null;
