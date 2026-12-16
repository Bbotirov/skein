// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  PAIRED_AT_KEY,
  RELAY_TOKEN_KEY,
  clearPairingStorageValues,
  hasStoredToken,
  legacyTokenKeys,
  migratedStorageValues,
  offlineConnectionState,
  pairStorageValues,
  selectStoredToken,
} from '../../../resources/browser-companion/extension/pairingCore.mjs';

describe('pairingCore (S23.2 pair-once)', () => {
  it('uses the stable relay token key after pairing', () => {
    const stored = pairStorageValues('relay-token-1', 1700000000000);
    expect(stored).toEqual({ [RELAY_TOKEN_KEY]: 'relay-token-1', [PAIRED_AT_KEY]: 1700000000000 });
    expect(selectStoredToken(stored, { id: 'skein-1234', port: 5000 })).toEqual({
      token: 'relay-token-1',
      source: 'stable',
      migrateFrom: null,
    });
  });

  it('returns the same stored token for a new Skein client id / PID', () => {
    const storage = pairStorageValues('relay-token-1');
    const first = selectStoredToken(storage, { id: 'skein-111', port: 41000 });
    const restarted = selectStoredToken(storage, { id: 'skein-222', port: 42000 });
    expect(first.token).toBe('relay-token-1');
    expect(restarted.token).toBe('relay-token-1');
    expect(restarted.migrateFrom).toBeNull();
  });

  it('migrates the legacy per-client key to the stable key and blanks the legacy slot', () => {
    const storage = { 'skeinToken-skein-111': 'legacy-token', 'skeinToken-41000': 'older-token' };
    const selected = selectStoredToken(storage, { id: 'skein-222', port: 42000 });
    expect(selected).toEqual({ token: 'legacy-token', source: 'legacy', migrateFrom: 'skeinToken-skein-111' });
    const patch = migratedStorageValues(selected.token, selected.migrateFrom);
    expect(patch).toEqual({ [RELAY_TOKEN_KEY]: 'legacy-token', 'skeinToken-skein-111': '' });
    const next = selectStoredToken({ ...storage, ...patch }, { id: 'skein-333', port: 43000 });
    expect(next).toMatchObject({ token: 'legacy-token', source: 'stable' });
  });

  it('prefers the legacy key matching the current client id or port', () => {
    const storage = { 'skeinToken-41000': 'port-token', 'skeinToken-skein-111': 'client-token' };
    expect(selectStoredToken(storage, { id: 'skein-999', port: 41000 })).toMatchObject({
      token: 'port-token',
      migrateFrom: 'skeinToken-41000',
    });
    expect(selectStoredToken(storage, { id: 'skein-111', port: 41000 })).toMatchObject({
      token: 'client-token',
      migrateFrom: 'skeinToken-skein-111',
    });
  });

  it('finds no token on fresh storage and ignores empty legacy slots', () => {
    expect(selectStoredToken({}, { id: 'skein-1', port: 1 })).toEqual({ token: '', source: 'none', migrateFrom: null });
    expect(selectStoredToken({ 'skeinToken-skein-1': '' }, { id: 'skein-1', port: 1 })).toEqual({ token: '', source: 'none', migrateFrom: null });
    expect(hasStoredToken({})).toBe(false);
    expect(hasStoredToken(pairStorageValues('t'))).toBe(true);
  });

  it('clears the stable key and every legacy key on unpair / revoke', () => {
    const storage = {
      [RELAY_TOKEN_KEY]: 'stable',
      [PAIRED_AT_KEY]: 123,
      'skeinToken-skein-1': 'a',
      'skeinToken-5000': 'b',
      other: 'keep',
    };
    expect(legacyTokenKeys(storage)).toEqual(['skeinToken-skein-1', 'skeinToken-5000']);
    const cleared = clearPairingStorageValues(storage);
    expect(cleared).toEqual({
      [RELAY_TOKEN_KEY]: '',
      [PAIRED_AT_KEY]: 0,
      'skeinToken-skein-1': '',
      'skeinToken-5000': '',
    });
    expect(cleared).not.toHaveProperty('other');
    expect(hasStoredToken({ ...storage, ...cleared })).toBe(false);
  });

  it('maps offline connection state: paired keeps disconnected, revoked wins, unpaired asks for pairing', () => {
    expect(offlineConnectionState({ paired: true })).toBe('disconnected');
    expect(offlineConnectionState({ paired: false })).toBe('pairing');
    expect(offlineConnectionState({ paired: true, revoked: true })).toBe('revoked');
  });
});
