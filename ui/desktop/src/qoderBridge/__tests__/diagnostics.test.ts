// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  MAX_BODY_BYTES,
  createDiagnosticsStore,
  redactText,
  sanitizeUrl,
} from '../../../resources/browser-companion/extension/diagnostics.mjs';

describe('diagnostics.mjs (Stage 5 network/console ring buffers)', () => {
  it('sanitizes secret query params and redacts tokens/cookies/PII', () => {
    const clean = sanitizeUrl('https://api.example.test/v1/data?token=secret123&page=2#frag');
    expect(clean).not.toContain('secret123');
    expect(clean).not.toContain('#frag');
    expect(clean).toContain('page=2');

    const text = redactText('Authorization: Bearer supersecretvalue123\nuser@example.com\n{"password":"pw1"}');
    expect(text).not.toContain('supersecretvalue123');
    expect(text).not.toContain('user@example.com');
    expect(text).not.toContain('pw1');
  });

  it('caps ring buffer at 200 entries, filters fetch/xhr, truncates bodies to 64KiB and clears on origin change', () => {
    const store = createDiagnosticsStore({ maxEntries: 200 });
    store.enableNetwork(1, 'https://a.test');
    for (let i = 0; i < 205; i += 1) {
      store.recordNetwork(1, { requestId: `r${i}`, method: 'GET', url: `https://a.test/api/${i}`, status: 200, type: i % 2 === 0 ? 'fetch' : 'xhr' });
    }
    const all = store.getNetwork(1, { limit: 200 });
    expect(all.total).toBe(200);
    const fetches = store.getNetwork(1, { type: 'fetch', limit: 200 });
    expect(fetches.entries.every((e) => e.type === 'fetch')).toBe(true);

    // Binary and unconsented bodies are skipped
    expect(store.storeBody(1, 'r10', { body: 'abc', mimeType: 'image/png', siteAllowedForBody: true }).ok).toBe(false);
    expect(store.storeBody(1, 'r10', { body: 'abc', mimeType: 'application/json', siteAllowedForBody: false }).ok).toBe(false);

    // Oversized text body is truncated to 64 KiB
    const big = 'x'.repeat(MAX_BODY_BYTES + 1024);
    const stored = store.storeBody(1, 'r100', { body: big, mimeType: 'text/plain', siteAllowedForBody: true });
    expect(stored.ok).toBe(true);
    expect(stored.truncated).toBe(true);
    expect(store.getBody(1, 'r100').body?.length).toBe(MAX_BODY_BYTES);

    // Console redacts secrets
    store.recordConsole(1, { level: 'error', text: 'Failed Bearer mysecret9999', stack: 'at foo (sk-1234567890abcdef)' });
    const con = store.getConsole(1);
    expect(con.entries[0].text).not.toContain('mysecret9999');
    expect(con.entries[0].stack).not.toContain('sk-1234567890abcdef');

    // Origin change clears buffers
    store.onOriginChange(1, 'https://b.test');
    expect(store.stats(1).networkCount).toBe(0);
    expect(store.stats(1).consoleCount).toBe(0);
  });
});
