import { describe, expect, it } from 'vitest';
import * as companion from '../../../resources/browser-companion/extension/safetyCore.mjs';
import { executeStandaloneTool } from '../../../resources/browser-companion/extension/standalonePolicy.mjs';
import * as app from '../../shared/browserConnector';

const TAB = { id: 7, url: 'https://shop.test/cart', title: 'Cart' };

function harness(inspected: Record<string, unknown>) {
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  const confirms: Array<{ title: string }> = [];
  const deps = {
    invoke: async (method: string, params: Record<string, unknown>) => {
      calls.push({ method, params });
      return method === 'page/inspect' ? { ok: true, data: inspected } : { ok: true, text: 'done' };
    },
    getActiveTab: async () => TAB,
    getTab: async () => TAB,
    requestPermission: async () => ({ decision: 'allow' as const }),
    requestConfirm: async (request: { title: string }) => {
      confirms.push(request);
      return true;
    },
  };
  return { deps: deps as unknown as Parameters<typeof executeStandaloneTool>[0]['deps'], calls, confirms };
}

describe.each([
  ['companion', companion],
  ['app', app],
])('activation keys (%s)', (_name, core) => {
  it.each(['Enter', 'enter', 'Ctrl+Enter', 'Shift + Enter', 'Space', 'ctrl+space'])('%s needs a confirmation', (key) => {
    expect(core.classifyBrowserAction({ kind: 'press_key', key })).toMatchObject({ needsConfirmation: true, reason: 'form-submit' });
  });

  it.each(['Tab', 'Escape', 'Ctrl+A', 'ArrowDown', 'e', '+', ''])('"%s" does not', (key) => {
    expect(core.classifyBrowserAction({ kind: 'press_key', key }).needsConfirmation).toBe(false);
  });

  it('pins only refs that are stable', () => {
    expect(core.inspectedTarget({ ref: 'e5', label: 'Pay' }, true)).toEqual({});
    expect(core.inspectedTarget({ ref: 'e5001', stableRef: true, label: 'Pay' }, false)).toEqual({ ref: 'e5001' });
    expect(core.inspectedTarget({ ref: 'e5001', stableRef: true, label: 'Pay' }, true)).toEqual({ ref: 'e5001', expectLabel: 'Pay' });
    expect(core.inspectedTarget(null, true)).toEqual({});
  });
});

describe('standalone actions run on the element that was checked', () => {
  it('sends the inspected ref and the confirmed label', async () => {
    const h = harness({ ref: 'e5001', stableRef: true, label: 'Pay $10', formSubmit: true });
    await executeStandaloneTool({ name: 'connector_click', args: { text: 'Pay' }, deps: h.deps });
    expect(h.confirms).toHaveLength(1);
    expect(h.calls.at(-1)).toMatchObject({ method: 'page/click', params: { ref: 'e5001', expectLabel: 'Pay $10' } });
  });

  it('types into the field found by its label, not by the typed text', async () => {
    const h = harness({ ref: 'e5002', stableRef: true, label: 'Name' });
    await executeStandaloneTool({ name: 'connector_type', args: { label: 'Name', text: 'Anna' }, deps: h.deps });
    expect(h.calls.at(-1)).toMatchObject({ method: 'page/type', params: { ref: 'e5002', text: 'Anna' } });
    expect(h.calls.at(-1)?.params).not.toHaveProperty('expectLabel');
  });

  it('asks before Ctrl+Enter and ties the key to the confirmed site', async () => {
    const h = harness({});
    await executeStandaloneTool({ name: 'connector_press_key', args: { key: 'Ctrl+Enter' }, deps: h.deps });
    expect(h.confirms[0]?.title).toBe('Press Ctrl+Enter on this page?');
    expect(h.calls.at(-1)).toMatchObject({ method: 'page/press_key', params: { expectOrigin: 'https://shop.test' } });
  });
});
