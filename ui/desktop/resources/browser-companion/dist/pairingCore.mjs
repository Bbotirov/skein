// S23.2: pure pairing-token storage rules shared by background.js and unit tests.
// The relay token is stored under one stable key so a new Skein PID / client id / Chrome restart
// keeps the pairing. Only an explicit unpair or a server revoke clears it.

export const RELAY_TOKEN_KEY = 'skeinRelayToken';
export const PAIRED_AT_KEY = 'skeinPairedAt';
export const LEGACY_TOKEN_PREFIX = 'skeinToken-';

/** All legacy per-client token keys (`skeinToken-<clientId|port>`) currently in storage. */
export function legacyTokenKeys(storage) {
  const source = storage && typeof storage === 'object' ? storage : {};
  return Object.keys(source).filter((key) => key.startsWith(LEGACY_TOKEN_PREFIX));
}

/**
 * Picks the relay token for a connection.
 * Stable key wins; otherwise the legacy key for this client (or any non-empty legacy key) is migrated.
 * @returns {{ token: string, source: 'stable' | 'legacy' | 'none', migrateFrom: string | null }}
 */
export function selectStoredToken(storage, client) {
  const source = storage && typeof storage === 'object' ? storage : {};
  const stable = source[RELAY_TOKEN_KEY];
  if (typeof stable === 'string' && stable) {
    return { token: stable, source: 'stable', migrateFrom: null };
  }
  if (client) {
    const preferred = `${LEGACY_TOKEN_PREFIX}${client.id || client.port}`;
    const legacy = source[preferred];
    if (typeof legacy === 'string' && legacy) {
      return { token: legacy, source: 'legacy', migrateFrom: preferred };
    }
  }
  for (const key of legacyTokenKeys(source)) {
    const value = source[key];
    if (typeof value === 'string' && value) {
      return { token: value, source: 'legacy', migrateFrom: key };
    }
  }
  return { token: '', source: 'none', migrateFrom: null };
}

/** Values written after a successful /pair: one stable token key plus the pairing time. */
export function pairStorageValues(token, now = Date.now()) {
  return { [RELAY_TOKEN_KEY]: String(token || ''), [PAIRED_AT_KEY]: now };
}

/** Values that move a legacy token to the stable key and blank the legacy slot. */
export function migratedStorageValues(token, legacyKey) {
  const values = { [RELAY_TOKEN_KEY]: String(token || '') };
  if (legacyKey) values[legacyKey] = '';
  return values;
}

/** Values that clear the stable token and every legacy token key (explicit unpair / revoke). */
export function clearPairingStorageValues(storage) {
  const values = { [RELAY_TOKEN_KEY]: '', [PAIRED_AT_KEY]: 0 };
  for (const key of legacyTokenKeys(storage)) values[key] = '';
  return values;
}

/** True when the storage snapshot contains any usable relay token. */
export function hasStoredToken(storage) {
  return Boolean(selectStoredToken(storage, null).token);
}

/** Connection state shown while there is no live websocket. */
export function offlineConnectionState({ revoked = false, paired = false } = {}) {
  if (revoked) return 'revoked';
  return paired ? 'disconnected' : 'pairing';
}

const MANUAL_CLIENT_PREFIX = 'manual-';

/**
 * Client the pairing code is sent to. A port the person typed wins over the one the native host
 * reported: with several Skein instances running they mean the instance showing them the code.
 */
export function pairTarget(current, typedPort) {
  if (!typedPort) return current ?? null;
  if (current?.port === typedPort) return current;
  return { id: `${MANUAL_CLIENT_PREFIX}${typedPort}`, port: typedPort, name: 'Skein' };
}

/**
 * Client to use after the native host reported its list, or after the socket closed (`live: false`).
 * An open socket is better evidence that Skein runs than the list, which arrives late and does not
 * know about clients paired by port.
 */
export function selectNativeClient({ clients = [], current = null, live = false } = {}) {
  const listed = current ? clients.find((client) => client.port === current.port) : undefined;
  if (current && live) return listed ?? current;
  if (listed) return listed;
  if (clients.length) return clients[0];
  return current?.id?.startsWith(MANUAL_CLIENT_PREFIX) ? current : null;
}
