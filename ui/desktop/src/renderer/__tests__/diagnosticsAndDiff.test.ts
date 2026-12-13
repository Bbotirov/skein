import { describe, expect, it } from 'vitest';
import { buildRedactedDebugBundle, redactSecrets } from '../../shared/diagnosticsBundle';
import { computeDiffHunks } from '../../shared/diffHunks';

describe('diagnosticsBundle & diffHunks', () => {
  it('redacts known secrets and API key patterns from debug bundle', () => {
    const raw = 'Authorization: Bearer my_secret_token_99 and key oc_sk_abcdef123456 and sk-proj-xyz12345678';
    const clean = redactSecrets(raw, ['custom-secret-value']);
    expect(clean).not.toContain('my_secret_token_99');
    expect(clean).not.toContain('oc_sk_abcdef123456');
    expect(clean).not.toContain('sk-proj-xyz12345678');

    const bundle = buildRedactedDebugBundle(
      {
        taskId: 't1',
        title: 'Debug oc_sk_live999999 test',
        modelId: 'e2e-mock-model',
        contextPercent: 14,
        turnsCount: 2,
        totalTokens: 450,
        lastTtfbMs: 220,
        avgToolLatencyMs: 35,
        toolNames: ['shell'],
        recentNotes: ['error with secret-xyz-123 inside log'],
      },
      ['secret-xyz-123'],
    );
    expect(bundle).not.toContain('oc_sk_live999999');
    expect(bundle).not.toContain('secret-xyz-123');
    expect(bundle).toContain('[REDACTED]');
    expect(bundle).toContain('e2e-mock-model');
  });

  it('computes structured diff hunks between before and after file contents', () => {
    expect(computeDiffHunks('a\nb', 'a\nb')).toEqual([]);
    const hunks = computeDiffHunks('line1\nold2\nline3\nold4', 'line1\nnew2\nline3\nnew4');
    expect(hunks.length).toBe(2);
    expect(hunks[0].removed).toEqual(['old2']);
    expect(hunks[0].added).toEqual(['new2']);
    expect(hunks[1].removed).toEqual(['old4']);
    expect(hunks[1].added).toEqual(['new4']);
  });
});
