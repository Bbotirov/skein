// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  createRefRegistry,
  diffSnapshots,
  formatRef,
  normalizeAxNodes,
  normalizeFrameTree,
  parseRef,
} from '../../../resources/browser-companion/extension/snapshot.mjs';
import { detectPageGate, waitReady } from '../../../resources/browser-companion/extension/pageState.mjs';

describe('snapshot.mjs & waitReady (Stage 3)', () => {
  it('formats/parses v2 generation refs and never reassigns retired refs', () => {
    expect(parseRef('@d2_fmain_n14')).toEqual({ kind: 'v2', ref: 'd2_fmain_n14', docGen: 2, frameKey: 'main', nodeSeq: 14 });
    expect(parseRef('e99')).toEqual({ kind: 'v1', ref: 'e99', docGen: null, frameKey: null, nodeSeq: 99 });
    expect(formatRef(3, 'f1', 7)).toBe('d3_ff1_n7');

    const reg = createRefRegistry({ docGen: 1, frameKey: '0' });
    const a = reg.issue('btn-a');
    const b = reg.issue('btn-b');
    expect(reg.validate(a).ok).toBe(true);
    expect(reg.validate(b).ok).toBe(true);
    reg.retire(a);
    expect(reg.validate(a)).toMatchObject({ ok: false, reason: 'retired' });
    // Unrelated element B stays valid after A is replaced.
    expect(reg.validate(b).ok).toBe(true);
    const a2 = reg.issue('btn-a-replaced');
    expect(a2).not.toBe(a);
    reg.advanceDocument();
    expect(reg.validate(b)).toMatchObject({ ok: false, reason: 'document-changed' });
  });

  it('distinguishes chromeFrameId, cdpFrameId, executionContextId and reports inaccessible frames', () => {
    const res = normalizeFrameTree(
      {
        frame: { id: 'TOP', url: 'https://a.test/', securityOrigin: 'https://a.test' },
        childFrames: [{ frame: { id: 'CHILD', url: 'https://b.test/embed', securityOrigin: 'https://b.test' } }],
      },
      {
        frameContexts: [{ cdpFrameId: 'TOP', chromeFrameId: 0, executionContextId: 11, accessible: true }],
        inaccessibleFrameIds: ['CHILD'],
      },
    );
    expect(res.frames).toHaveLength(2);
    expect(res.frames[0]).toMatchObject({ cdpFrameId: 'TOP', chromeFrameId: 0, executionContextId: 11, accessible: true });
    expect(res.inaccessibleFrames).toEqual([
      { cdpFrameId: 'CHILD', chromeFrameId: null, origin: 'https://b.test', reason: 'cross-origin-or-sandboxed' },
    ]);
  });

  it('skips ignored/decorative nodes, coalesces text runs, redacts passwords, caps at 250 with truncated', () => {
    const raw = [
      { ignored: true, role: { value: 'button' }, name: { value: 'Ghost' } },
      { role: { value: 'none' }, name: { value: 'Decor' } },
      { role: { value: 'StaticText' }, name: { value: 'Hello' } },
      { role: { value: 'StaticText' }, name: { value: 'world' } },
      { role: { value: 'textbox' }, name: { value: 'Password' }, value: { value: 'hunter2' }, properties: [{ name: 'password', value: { value: true } }] },
      ...Array.from({ length: 260 }, (_, i) => ({ role: { value: 'button' }, name: { value: `Btn ${i}` } })),
    ];
    const snap = normalizeAxNodes(raw, { docGen: 1, frameKey: '0', maxNodes: 250 });
    expect(snap.totalCount).toBe(262);
    expect(snap.truncated).toBe(true);
    expect(snap.nodes).toHaveLength(250);
    expect(snap.nodes[0]).toMatchObject({ role: 'text', name: 'Hello world' });
    expect(snap.nodes[1]).toMatchObject({ role: 'textbox', name: 'Password', value: '[hidden]' });
  });

  it('computes diff and resets with reason when document changes', () => {
    const prev = {
      documentId: 'doc-1',
      snapshotVersion: 1,
      nodes: [
        { ref: 'd1_f0_n1', role: 'button', name: 'Open', frameId: '0' },
        { ref: 'd1_f0_n2', role: 'button', name: 'Old', frameId: '0' },
      ],
    };
    const next = {
      documentId: 'doc-1',
      snapshotVersion: 2,
      nodes: [
        { ref: 'd1_f0_n1', role: 'button', name: 'Open (1)', frameId: '0' },
        { ref: 'd1_f0_n3', role: 'button', name: 'New', frameId: '0' },
      ],
      totalCount: 2,
      truncated: false,
    };
    const diff = diffSnapshots(prev, next);
    expect(diff.diff).toBe(true);
    if (diff.diff) {
      expect(diff.added.map((n) => n.ref)).toEqual(['d1_f0_n3']);
      expect(diff.removed).toEqual(['d1_f0_n2']);
      expect(diff.changed.map((n) => n.ref)).toEqual(['d1_f0_n1']);
    }
    const reset = diffSnapshots(prev, { ...next, documentId: 'doc-2' });
    expect(reset.diff).toBe(false);
    if (!reset.diff) expect(reset.resetReason).toBe('document-changed');
  });

  it('waitReady accepts simple pages and stops immediately on LOGIN_REQUIRED/CAPTCHA_DETECTED', async () => {
    let t = 0;
    const okRes = await waitReady({
      now: () => t,
      sleep: async (ms) => { t += ms; },
      probe: async () => ({
        readyState: 'complete',
        meaningfulNodes: 1,
        lastMutationAt: -1000,
        lastSignificantRequestAt: -1000,
        inFlightSignificantRequests: 0,
      }),
    });
    expect(okRes.ok).toBe(true);

    expect(detectPageGate({ url: 'https://example.com/login', hasPasswordField: true }).code).toBe('LOGIN_REQUIRED');
    const captchaRes = await waitReady({
      probe: async () => ({ readyState: 'loading', gate: { hasCaptcha: true } }),
    });
    expect(captchaRes).toMatchObject({ ok: false, code: 'CAPTCHA_DETECTED' });
  });
});
