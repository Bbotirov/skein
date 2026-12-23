// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { executeStandaloneTool, resolveSitePermission, type StandalonePolicyDeps, type StandaloneToolResult } from '../../../resources/browser-companion/extension/standalonePolicy.mjs';

const ORIGIN = 'https://example.com';
const TAB = { id: 7, title: 'Example page', url: `${ORIGIN}/page` };

function makeDeps(overrides: Partial<StandalonePolicyDeps> = {}) {
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  const logs: Array<{ action: string; detail: string; outcome: string; tabTitle: string; tabUrl: string }> = [];
  const results: Record<string, StandaloneToolResult> = {
    'page/inspect': { ok: true, data: { label: 'More info', text: 'More info', formSubmit: false, passwordField: false } },
    'page/click': { ok: true, text: 'Clicked' },
    'page/type': { ok: true, text: 'Typed' },
    'page/select': { ok: true, text: 'Selected' },
    'page/snapshot': { ok: true, text: 'refs: e1 button' },
    'tab/context': { ok: true, text: 'Title: Example page' },
    'tab/screenshot': { ok: true, text: 'Screenshot', data: { dataUrl: 'data:image/png;base64,AAAA' } },
    'tabs/list': { ok: true, text: 'Tabs (1)' },
    'tabs/open': { ok: true, text: 'Opened', data: { tab: { id: 8, title: 'New', url: 'https://example.org/' } } },
  };
  let counter = 0;
  const deps: StandalonePolicyDeps = {
    invoke: vi.fn(async (method: string, params: Record<string, unknown>) => {
      calls.push({ method, params });
      return results[method] ?? { ok: true, text: `${method} ok` };
    }),
    getActiveTab: vi.fn(async () => TAB),
    getTab: vi.fn(async (tabId: number) => (tabId === TAB.id ? TAB : null)),
    requestPermission: vi.fn(async () => ({ decision: 'allow' as const, always: false, readOnly: false })),
    requestConfirm: vi.fn(async () => true),
    logAction: vi.fn((entry) => logs.push(entry)),
    now: () => 1700000000000,
    newId: (prefix: string) => `${prefix}-${++counter}`,
    ...overrides,
  };
  return { deps, calls, logs };
}

describe('standalonePolicy (S23.2)', () => {
  it('asks for read permission on first page read, then runs the tool and logs it', async () => {
    const { deps, calls, logs } = makeDeps();
    const res = await executeStandaloneTool({ name: 'connector_snapshot', args: { mode: 'compact' }, deps });
    expect(res.ok).toBe(true);
    expect(deps.requestPermission).toHaveBeenCalledTimes(1);
    const [request, meta] = (deps.requestPermission as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(meta).toEqual({ origin: ORIGIN, mode: 'read' });
    expect(request).toMatchObject({
      id: 'perm-1',
      origin: ORIGIN,
      title: `Allow Skein on ${ORIGIN}?`,
      allowLabel: 'Allow once',
      allowAlwaysLabel: 'Always allow',
      denyLabel: 'Deny',
      readOnlyLabel: 'Read only',
      expiresAt: 1700000060000,
    });
    expect(calls).toContainEqual({ method: 'page/snapshot', params: { tabId: TAB.id, mode: 'compact' } });
    expect(logs.at(-1)).toMatchObject({ action: 'Accessibility snapshot (compact)', detail: ORIGIN, outcome: 'ok', tabTitle: TAB.title });
  });

  it('blocks a tool when site permission is denied and never invokes the page method', async () => {
    const { deps, calls } = makeDeps({
      requestPermission: vi.fn(async () => ({ decision: 'deny' as const, always: false, readOnly: false })),
    });
    const res = await executeStandaloneTool({ name: 'connector_click', args: { selector: '#act' }, deps });
    expect(res).toMatchObject({ ok: false, code: 'NO_HOST_PERMISSION', error: 'Action cancelled by the user', text: 'Action cancelled by the user' });
    expect(calls).toHaveLength(0);
  });

  it('refuses mutating actions on a read-only site and allows reads', async () => {
    const requestPermission = vi.fn(async (_req: unknown, meta: { mode: string }) => ({
      decision: 'allow' as const,
      always: false,
      readOnly: meta.mode === 'act',
    }));
    const { deps, calls } = makeDeps({ requestPermission });
    const click = await executeStandaloneTool({ name: 'connector_click', args: { selector: '#act' }, deps });
    expect(click).toMatchObject({ ok: false, code: 'NO_HOST_PERMISSION', error: `${ORIGIN} is allowed for reading only`, text: `${ORIGIN} is allowed for reading only` });
    expect(calls).toHaveLength(0);
    const read = await executeStandaloneTool({ name: 'connector_read_tab', args: {}, deps });
    expect(read.ok).toBe(true);
    expect(calls[0].method).toBe('tab/context');
  });

  it('asks for act permission for actions and confirms pay-like clicks before clicking', async () => {
    const requestConfirm = vi.fn(async () => true);
    const { deps, calls, logs } = makeDeps({
      requestConfirm,
      invoke: vi.fn(async (method: string, params: Record<string, unknown>) => {
        calls.push({ method, params });
        if (method === 'page/inspect') return { ok: true, data: { label: 'Pay now', text: 'Pay now', formSubmit: false, passwordField: false } };
        if (method === 'page/click') return { ok: true, text: 'Clicked Pay' };
        return { ok: true };
      }),
    });
    const res = await executeStandaloneTool({ name: 'connector_click', args: { selector: '#pay' }, deps });
    expect(res.ok).toBe(true);
    expect((deps.requestPermission as ReturnType<typeof vi.fn>).mock.calls[0][1]).toEqual({ origin: ORIGIN, mode: 'act' });
    expect(requestConfirm).toHaveBeenCalledTimes(1);
    const [confirmReq, confirmMeta] = (requestConfirm as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(confirmReq).toMatchObject({
      id: 'confirm-2',
      kind: 'dangerous-action',
      title: 'Submit this form?',
      origin: ORIGIN,
      confirmLabel: 'Allow once',
      cancelLabel: 'Cancel',
    });
    expect(confirmReq.description).toContain('Click Pay now');
    expect(confirmMeta).toMatchObject({ origin: ORIGIN, tool: 'click' });
    expect(calls.map((c) => c.method)).toEqual(['page/inspect', 'page/click']);
    expect(logs.at(-1)).toMatchObject({ action: 'Click Pay now', outcome: 'ok' });
  });

  it('blocks a denied confirmation: tool returns cancelled and click is not executed', async () => {
    const { deps, calls, logs } = makeDeps({
      requestConfirm: vi.fn(async () => false),
      invoke: vi.fn(async (method: string, params: Record<string, unknown>) => {
        calls.push({ method, params });
        if (method === 'page/inspect') return { ok: true, data: { label: 'Submit order', text: 'Submit order', formSubmit: true } };
        return { ok: true };
      }),
    });
    const res = await executeStandaloneTool({ name: 'connector_click', args: { selector: '#submit' }, deps });
    expect(res).toEqual({ ok: false, error: 'Action cancelled by the user' });
    expect(calls.map((c) => c.method)).toEqual(['page/inspect']);
    expect(logs.at(-1)).toMatchObject({ outcome: 'denied', action: 'Click Submit order' });
  });

  it('confirms typing into password fields and forwards typed text only after approval', async () => {
    const requestConfirm = vi.fn(async () => true);
    const { deps, calls } = makeDeps({
      requestConfirm,
      invoke: vi.fn(async (method: string, params: Record<string, unknown>) => {
        calls.push({ method, params });
        if (method === 'page/inspect') return { ok: true, data: { label: 'Password', text: '', passwordField: true } };
        return { ok: true, text: 'Typed' };
      }),
    });
    const res = await executeStandaloneTool({ name: 'connector_type', args: { selector: '#pw', text: 'hunter2' }, deps });
    expect(res.ok).toBe(true);
    expect(requestConfirm).toHaveBeenCalledTimes(1);
    expect((requestConfirm as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({ kind: 'password-field' });
    const typeCall = calls.find((c) => c.method === 'page/type');
    expect(typeCall?.params).toMatchObject({ selector: '#pw', text: 'hunter2' });
    // Action log never contains typed text
    const logText = JSON.stringify((deps.logAction as ReturnType<typeof vi.fn>).mock.calls);
    expect(logText).not.toContain('hunter2');
  });

  it('confirms pressing Enter and blocks when cancelled', async () => {
    const requestConfirm = vi.fn(async () => false);
    const { deps, calls } = makeDeps({ requestConfirm });
    const res = await executeStandaloneTool({ name: 'connector_press_key', args: { key: 'Enter' }, deps });
    expect(res).toEqual({ ok: false, error: 'Action cancelled by the user' });
    expect((requestConfirm as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({
      title: 'Press Enter on this page?',
      kind: 'dangerous-action',
    });
    expect(calls).toHaveLength(0);
  });

  it('confirms sensitive navigation and rejects forbidden URLs before any permission dialog', async () => {
    const requestConfirm = vi.fn(async () => false);
    const { deps, calls } = makeDeps({ requestConfirm });
    const login = await executeStandaloneTool({ name: 'connector_navigate', args: { url: 'https://example.com/login' }, deps });
    expect(login).toMatchObject({ ok: false, code: 'CONFIRM_REQUIRED', error: 'Action cancelled by the user', text: 'Action cancelled by the user' });
    expect((requestConfirm as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({ kind: 'sensitive-navigation' });
    expect(calls).toHaveLength(0);

    const chrome = await executeStandaloneTool({ name: 'connector_navigate', args: { url: 'chrome://settings' }, deps });
    expect(chrome.ok).toBe(false);
    expect(chrome.error).toMatch(/Only http\(s\) URLs|cannot read or control/i);
    const file = await executeStandaloneTool({ name: 'connector_navigate', args: { url: 'file:///C:/secret.txt' }, deps });
    expect(file.ok).toBe(false);
    const store = await executeStandaloneTool({ name: 'connector_navigate', args: { url: 'https://chromewebstore.google.com/detail/x' }, deps });
    expect(store.ok).toBe(false);
    expect(store.error).toMatch(/cannot read or control/i);
    expect((deps.requestPermission as ReturnType<typeof vi.fn>).mock.calls.every(([, meta]) => meta.origin === 'https://example.com')).toBe(true);
    // Forbidden pages are rejected before any permission prompt or browser method call.
    const permCalls = (deps.requestPermission as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(permCalls).toBe(1); // only from the cancelled /login navigation attempt
    expect((deps.requestConfirm as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  it('sends an explicit web search to Chrome without typing into the current page', async () => {
    const { deps, calls } = makeDeps();
    await executeStandaloneTool({ name: 'connector_search_site', args: { web: true, query: '  a & b  ' }, deps });
    expect(calls).toEqual([{ method: 'tabs/search', params: { query: 'a & b' } }]);
  });

  it('search_site types into the page search field without a confirmation dialog or external navigation', async () => {
    const { deps, calls } = makeDeps();
    const res = await executeStandaloneTool({ name: 'connector_search_site', args: { query: 'discord nitro' }, deps });
    expect(res.ok).toBe(true);
    expect(calls).toContainEqual({ method: 'page/search_site', params: { query: 'discord nitro', tabId: TAB.id } });
    expect(deps.requestPermission).toHaveBeenCalledTimes(1);
    expect((deps.requestPermission as ReturnType<typeof vi.fn>).mock.calls[0][1]).toEqual({ origin: ORIGIN, mode: 'act' });
    expect(deps.requestConfirm).not.toHaveBeenCalled();
  });

  it('lists tabs without site permission and rejects non-browser or unknown tools', async () => {
    const { deps, calls } = makeDeps();
    const list = await executeStandaloneTool({ name: 'connector_list_tabs', args: {}, deps });
    expect(list.ok).toBe(true);
    expect(deps.requestPermission).not.toHaveBeenCalled();
    expect(calls[0]).toEqual({ method: 'tabs/list', params: {} });
    for (const bad of ['desktop_shell', 'connector_run_command', 'connector_eval', 'read_file', 'connector_web_search']) {
      const res = await executeStandaloneTool({ name: bad, args: {}, deps });
      expect(res.ok, bad).toBe(false);
      expect(res.error, bad).toMatch(/Unknown|unsupported|not available/i);
    }
  });

  it('maps the remaining connector tools to the right browser methods', async () => {
    const { deps, calls } = makeDeps();
    const cases: Array<[string, Record<string, unknown>, string, Record<string, unknown>?]> = [
      ['connector_read_tab', {}, 'tab/context'],
      ['connector_extract', { selector: '#data' }, 'page/extract'],
      ['connector_console', { level: 'error' }, 'page/console'],
      ['connector_network', { type: 'fetch' }, 'page/network'],
      ['connector_screenshot', {}, 'tab/screenshot'],
      ['connector_scroll', { deltaY: 400 }, 'page/scroll'],
      ['connector_scroll_to', { selector: '#end' }, 'page/scroll_to'],
      ['connector_hover', { selector: '#menu' }, 'page/hover'],
      ['connector_wait_for', { selector: '#done', state: 'visible', timeoutMs: 500 }, 'page/wait_for'],
      ['connector_back', {}, 'tabs/back'],
      ['connector_forward', {}, 'tabs/forward'],
      ['connector_reload', {}, 'tabs/reload'],
      ['connector_switch_tab', { tabId: 7 }, 'tabs/activate'],
      ['connector_close_tab', { tabId: 7 }, 'tabs/close'],
      ['connector_search_site', { query: 'music' }, 'page/search_site'],
    ];
    for (const [name, args, method, expected] of cases) {
      const res = await executeStandaloneTool({ name, args, deps });
      expect(res.ok, name).toBe(true);
      const last = calls.filter((c) => c.method === method).at(-1);
      expect(last, method).toBeTruthy();
      if (expected) expect(last?.params).toMatchObject(expected);
    }
  });

  describe('S30: the tab that was checked is the tab that is used', () => {
    const SHOP = { id: 9, title: 'Shop', url: 'https://shop.example/' };

    it.each(['connector_click', 'connector_double_click', 'connector_right_click', 'connector_drag'])('%s inspects the requested tab', async (name) => {
      const { deps, calls } = makeDeps({ getTab: vi.fn(async () => SHOP) });
      await executeStandaloneTool({ name, args: { selector: '#buy', toSelector: '#x', tabId: 9 }, deps });
      expect(calls.map((c) => c.params.tabId)).toEqual([9, 9]);
    });

    it('keeps the approved tab when the user switches tabs while the dialog is open', async () => {
      let active: typeof TAB = TAB;
      const { deps, calls } = makeDeps({
        getActiveTab: vi.fn(async () => active),
        requestPermission: vi.fn(async () => {
          active = SHOP;
          return { decision: 'allow' as const, always: false, readOnly: false };
        }),
      });
      await executeStandaloneTool({ name: 'connector_scroll', args: { deltaY: 5 }, deps });
      expect(calls).toEqual([{ method: 'page/scroll', params: { deltaY: 5, deltaX: undefined, tabId: TAB.id } }]);
    });

    // v2 policy: explicit tabId always takes priority across all tools, including screenshot/back/forward/reload.
    it.each(['connector_screenshot', 'connector_back', 'connector_forward', 'connector_reload'])('%s respects explicit tabId', async (name) => {
      const { deps } = makeDeps({ getTab: vi.fn(async (id: number) => (id === SHOP.id ? SHOP : TAB)) });
      await executeStandaloneTool({ name, args: { tabId: 9 }, deps });
      expect((deps.requestPermission as ReturnType<typeof vi.fn>).mock.calls[0][1].origin).toBe('https://shop.example');
    });

    it('does not write the site search query to the action log', async () => {
      const { deps, logs } = makeDeps();
      await executeStandaloneTool({ name: 'connector_search_site', args: { query: 'private words' }, deps });
      expect(logs.at(-1)).toMatchObject({ action: 'Search on site', detail: ORIGIN });
      expect(JSON.stringify(logs)).not.toContain('private words');
    });
  });

  it('S30: Allow all sites answers unknown sites once and never overrides an explicit rule', () => {
    const allow = { decision: 'allow', always: false, readOnly: false };
    expect(resolveSitePermission({ allowAllSites: true, existing: undefined, mode: 'act' })).toEqual(allow);
    expect(resolveSitePermission({ allowAllSites: true, existing: { decision: 'deny', readOnly: false }, mode: 'read' })?.decision).toBe('deny');
    expect(resolveSitePermission({ allowAllSites: true, existing: { decision: 'allow', readOnly: true }, mode: 'act' })?.readOnly).toBe(true);
    expect(resolveSitePermission({ allowAllSites: false, existing: { decision: 'allow', readOnly: false }, mode: 'act' })).toEqual(allow);
    expect(resolveSitePermission({ allowAllSites: false, existing: undefined, mode: 'read' })).toBeNull();
  });
});
