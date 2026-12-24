// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as em from '../effortMapping';

describe('resolveDraftEffort (new chat effort follows settings/overrides, never stale boot default)', () => {
  it('prefers model override thinkingEffort over global default and falls back cleanly', () => {
    const fn = (em as unknown as { resolveDraftEffort?: (...a: unknown[]) => string }).resolveDraftEffort!;
    expect(typeof fn).toBe('function');
    const model = {
      defaultReasoningEffort: 'max',
      overrides: {
        m1: { thinkingEffort: 'high' },
        m2: { thinkingEffort: 'invalid' },
      },
    };
    expect(fn(model, 'm1')).toBe('high');
    expect(fn(model, 'm3')).toBe('max');
    expect(fn(model, 'm2')).toBe('max');
    expect(fn({ defaultReasoningEffort: 'off' }, undefined)).toBe('off');
    expect(fn({ defaultReasoningEffort: 'bogus' }, undefined)).toBe('medium');
  });
});
