// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { canAutoRetry, classifyError, makeError } from '../../../resources/browser-companion/extension/errorsCore.mjs';

describe('companion actions v2 (Stage 4 typed errors & safe retry discipline)', () => {
  it('classifies occlusion, stale, not interactive and timeout errors with v1 text compatibility', () => {
    const occ = makeError({ code: 'ELEMENT_OCCLUDED', error: 'Target element is occluded by "Cookie banner"' });
    expect(occ).toMatchObject({
      ok: false,
      code: 'ELEMENT_OCCLUDED',
      retryable: false,
      text: 'Target element is occluded by "Cookie banner"',
      error: 'Target element is occluded by "Cookie banner"',
    });
    expect(classifyError(new Error('Target element is occluded by modal')).code).toBe('ELEMENT_OCCLUDED');
    expect(classifyError(new Error('Element e12 is no longer on this page')).code).toBe('ELEMENT_STALE');
    expect(classifyError(new Error('"Save" is disabled, so nothing was done.')).code).toBe('NOT_INTERACTIVE');
    expect(classifyError(new Error('Timed out after 5000 ms waiting for visible')).code).toBe('TIMEOUT');
  });

  it('allows at most 1 automatic retry and never retries side-effecting operations', () => {
    const stale = makeError({ code: 'ELEMENT_STALE', error: 'stale', retryable: true });
    expect(canAutoRetry(stale, { attempts: 0, sideEffect: false })).toBe(true);
    expect(canAutoRetry(stale, { attempts: 1, sideEffect: false })).toBe(false);
    expect(canAutoRetry(stale, { attempts: 0, sideEffect: true })).toBe(false);

    const occ = makeError({ code: 'ELEMENT_OCCLUDED', error: 'covered', retryable: false });
    expect(canAutoRetry(occ, { attempts: 0, sideEffect: false })).toBe(false);
  });
});
