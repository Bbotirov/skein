// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as em from '../effortMapping';

describe('proxy reasoning effort precedence (active run over stale meta)', () => {
  it('pickProxyEffort prefers active run effort over persisted session meta effort', () => {
    const mod = em as unknown as {
      pickProxyEffort?: (args: { runEffort?: string; metaEffort?: string; overrideEffort?: string; defaultEffort?: string }) => string | null;
    };
    expect(typeof mod.pickProxyEffort).toBe('function');
    // User just changed effort to 'max' and sent before fire-and-forget meta write landed
    expect(mod.pickProxyEffort!({ runEffort: 'max', metaEffort: 'medium', overrideEffort: 'low', defaultEffort: 'high' })).toBe('max');
    expect(mod.pickProxyEffort!({ runEffort: 'off', metaEffort: 'max' })).toBe('off');
    // Fallback order when no active run effort
    expect(mod.pickProxyEffort!({ metaEffort: 'low', overrideEffort: 'max', defaultEffort: 'off' })).toBe('low');
    expect(mod.pickProxyEffort!({ overrideEffort: 'max', defaultEffort: 'off' })).toBe('max');
    expect(mod.pickProxyEffort!({ defaultEffort: 'max' })).toBe('max');
    expect(mod.pickProxyEffort!({})).toBeNull();
  });
});
