// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createCdpManager, isAllowedCdpCommand } from '../../../resources/browser-companion/extension/cdp.mjs';

function makeDebugger() {
  const attach = vi.fn(async () => undefined);
  const detach = vi.fn(async () => undefined);
  const sendCommand = vi.fn(async () => ({ ok: true }));
  let detachCb: ((src: { tabId: number }, reason: string) => void) | null = null;
  return {
    attach,
    detach,
    sendCommand,
    onDetach: {
      addListener: vi.fn((fn) => { detachCb = fn; }),
      removeListener: vi.fn(),
    },
    fireDetach: (tabId: number, reason = 'target_closed') => detachCb?.({ tabId }, reason),
  };
}

function makeTabs() {
  let removedCb: ((tabId: number) => void) | null = null;
  return {
    onRemoved: {
      addListener: vi.fn((fn) => { removedCb = fn; }),
      removeListener: vi.fn(),
    },
    fireRemoved: (tabId: number) => removedCb?.(tabId),
  };
}

describe('cdp.mjs (Stage 3 lazy per-tab CDP manager)', () => {
  it('enforces strict named CDP command allowlist', () => {
    expect(isAllowedCdpCommand('Accessibility.getFullAXTree')).toBe(true);
    expect(isAllowedCdpCommand('Page.captureScreenshot')).toBe(true);
    expect(isAllowedCdpCommand('Runtime.evaluate')).toBe(false);
    expect(isAllowedCdpCommand('Page.addScriptToEvaluateOnNewDocument')).toBe(false);
  });

  it('uses one lazy session, releases after work, and blocks disallowed commands', async () => {
    const dbg = makeDebugger();
    const tabs = makeTabs();
    const cdp = createCdpManager({ debuggerApi: dbg, tabsApi: tabs });
    const res = await cdp.withSession(7, async ({ send }) => {
      await send('Page.getFrameTree', {});
      await expect(send('Runtime.evaluate', { expression: '1+1' })).rejects.toThrow(/Disallowed CDP command/);
      return 'done';
    });
    expect(res).toBe('done');
    expect(dbg.attach).toHaveBeenCalledTimes(1);
    expect(dbg.detach).toHaveBeenCalledTimes(1);
    expect(cdp.status(7).attached).toBe(false);
  });

  it('returns controlled DETACHED error without detaching when DevTools owns the tab', async () => {
    const dbg = makeDebugger();
    dbg.attach.mockRejectedValueOnce(new Error('Another debugger is already attached to the tab'));
    const cdp = createCdpManager({ debuggerApi: dbg, tabsApi: makeTabs() });
    await expect(cdp.withSession(9, async () => 'x')).rejects.toMatchObject({ code: 'DETACHED' });
    expect(dbg.detach).not.toHaveBeenCalled();
  });

  it('cleans up session state on onDetach and tabs.onRemoved', async () => {
    const dbg = makeDebugger();
    const tabs = makeTabs();
    const detached: Array<[number, string]> = [];
    const cdp = createCdpManager({ debuggerApi: dbg, tabsApi: tabs, onSessionDetached: (id, reason) => detached.push([id, reason]) });
    await cdp.withSession(5, async () => undefined, { keepAlive: true });
    expect(cdp.status(5).attached).toBe(true);
    dbg.fireDetach(5, 'canceled_by_user');
    expect(cdp.status(5).attached).toBe(false);
    expect(detached).toContainEqual([5, 'canceled_by_user']);

    await cdp.withSession(6, async () => undefined, { keepAlive: true });
    tabs.fireRemoved(6);
    expect(cdp.status(6).attached).toBe(false);
  });
});
