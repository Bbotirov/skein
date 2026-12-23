// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { executeStandaloneTool } from '../../../resources/browser-companion/extension/standalonePolicy.mjs';

const NEWTAB = { id: 1, title: 'New Tab', url: 'chrome://newtab/' };
const PAGE_A = { id: 10, title: 'Page A', url: 'https://a.example.test/' };
const PAGE_B = { id: 20, title: 'Page B', url: 'https://b.example.test/' };

describe('companion routing v2 (Stage 1 regression tests)', () => {
  it('opens an allowed HTTPS URL from chrome://newtab with newTab=true without passing protected tabId', async () => {
    const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
    const res = await executeStandaloneTool({
      name: 'connector_navigate',
      args: { url: 'https://a.example.test/start', newTab: true },
      deps: {
        getActiveTab: vi.fn(async () => NEWTAB),
        getTab: vi.fn(async (id: number) => (id === NEWTAB.id ? NEWTAB : null)),
        requestPermission: vi.fn(async () => ({ decision: 'allow' as const, always: false, readOnly: false })),
        invoke: vi.fn(async (method: string, params: Record<string, unknown>) => {
          calls.push({ method, params });
          // Reproduce background.js runAndObserve guard: passing a protected tabId fails.
          if (method === 'tabs/open' && params.tabId === NEWTAB.id) {
            return { ok: false, error: 'Protected tab' };
          }
          return { ok: true, text: 'Opened', data: { tab: { id: 99, title: 'Start', url: String(params.url) } } };
        }),
      },
    });
    expect(res.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('tabs/open');
    expect(calls[0].params.tabId).toBeUndefined();
    expect(calls[0].params.newTab).toBe(true);
  });

  it('rejects disallowed schemes with SCHEME_NOT_ALLOWED and never invokes tabs/open', async () => {
    const invoke = vi.fn(async () => ({ ok: true }));
    const res = await executeStandaloneTool({
      name: 'connector_navigate',
      args: { url: 'javascript:alert(1)', newTab: true },
      deps: { getActiveTab: vi.fn(async () => NEWTAB), invoke },
    });
    expect(res.ok).toBe(false);
    expect((res as { code?: string }).code).toBe('SCHEME_NOT_ALLOWED');
    expect((res as { text?: string }).text).toBeTruthy();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('rejects chrome:// destinations with PROTECTED_PAGE and never opens about:blank', async () => {
    const invoke = vi.fn(async () => ({ ok: true }));
    const res = await executeStandaloneTool({
      name: 'connector_navigate',
      args: { url: 'chrome://settings', newTab: true },
      deps: { getActiveTab: vi.fn(async () => NEWTAB), invoke },
    });
    expect(res.ok).toBe(false);
    expect((res as { code?: string }).code).toBe('PROTECTED_PAGE');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('returns DETACHED when an explicit tabId is closed instead of falling back to active tab', async () => {
    const invoke = vi.fn(async () => ({ ok: true }));
    const res = await executeStandaloneTool({
      name: 'connector_snapshot',
      args: { tabId: 999 },
      deps: {
        getActiveTab: vi.fn(async () => PAGE_A),
        getTab: vi.fn(async (id: number) => (id === PAGE_A.id ? PAGE_A : null)),
        requestPermission: vi.fn(async () => ({ decision: 'allow' as const, always: false, readOnly: false })),
        invoke,
      },
    });
    expect(res.ok).toBe(false);
    expect((res as { code?: string }).code).toBe('DETACHED');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('respects explicit tabId even on screenshot/scroll/back/forward/reload', async () => {
    const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
    const tabs = new Map([[PAGE_A.id, PAGE_A], [PAGE_B.id, PAGE_B]]);
    const res = await executeStandaloneTool({
      name: 'connector_scroll',
      args: { tabId: PAGE_B.id, deltaY: 200 },
      deps: {
        getActiveTab: vi.fn(async () => PAGE_A),
        getTab: vi.fn(async (id: number) => tabs.get(id) ?? null),
        requestPermission: vi.fn(async () => ({ decision: 'allow' as const, always: false, readOnly: false })),
        invoke: vi.fn(async (method: string, params: Record<string, unknown>) => {
          calls.push({ method, params });
          return { ok: true, text: 'scrolled' };
        }),
      },
    });
    expect(res.ok).toBe(true);
    expect(calls[0].params.tabId).toBe(PAGE_B.id);
  });

  it('returns NO_HOST_PERMISSION when site permission is denied', async () => {
    const invoke = vi.fn(async () => ({ ok: true }));
    const res = await executeStandaloneTool({
      name: 'connector_navigate',
      args: { url: 'https://denied.example.test/', newTab: true },
      deps: {
        getActiveTab: vi.fn(async () => NEWTAB),
        requestPermission: vi.fn(async () => ({ decision: 'deny' as const, always: false, readOnly: false })),
        invoke,
      },
    });
    expect(res.ok).toBe(false);
    expect((res as { code?: string }).code).toBe('NO_HOST_PERMISSION');
    expect(invoke).not.toHaveBeenCalled();
  });
});
