import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

describe('S25 inline status colors use theme tokens', () => {
  it('no literal ok/danger/accent hex in inline styles outside the allowlist (scripts/codemod-color-tokens.mjs)', async () => {
    const mod = (await import(pathToFileURL(path.resolve(__dirname, '../../../scripts/codemod-color-tokens.mjs')).href)) as {
      scan: () => Array<{ file: string; count: number }>;
      rewrite: (s: string) => { out: string; n: number };
    };
    expect(mod.scan()).toEqual([]);
    expect(mod.rewrite("style={{ color: ok ? '#73CD94' : '#f87171' }}").out).toBe("style={{ color: ok ? 'var(--ok)' : 'var(--danger-soft)' }}");
  });
});
