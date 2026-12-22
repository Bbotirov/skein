import { describe, expect, it } from 'vitest';
import {
  changesPage,
  createPageReporter,
  findOpenedTab,
  runAndSettle,
  settlePage,
  type PageTab,
} from '../../../resources/browser-companion/extension/pageState.mjs';

type Listener = (tabId: number, info: { status?: string }) => void;

function fakeTabs(initial: PageTab) {
  let tab = initial;
  const listeners = new Set<Listener>();
  return {
    listeners,
    set: (patch: PageTab) => {
      tab = { ...tab, ...patch };
      if (patch.status) listeners.forEach((listener) => listener(tab.id ?? 0, { status: patch.status }));
    },
    api: {
      get: async () => tab,
      onUpdated: {
        addListener: (listener: Listener) => void listeners.add(listener),
        removeListener: (listener: Listener) => void listeners.delete(listener),
      },
    },
  };
}

describe('runAndSettle', () => {
  it('waits for the new page instead of accepting the old one, which still reports complete', async () => {
    const tabs = fakeTabs({ id: 1, url: 'https://a.example/old', status: 'complete' });
    const tab = await runAndSettle({
      tabs: tabs.api,
      trigger: async () => {
        setTimeout(() => tabs.set({ status: 'loading' }), 10);
        setTimeout(() => tabs.set({ status: 'complete', url: 'https://a.example/new' }), 30);
        return 1;
      },
      graceMs: 100,
    });
    expect(tab?.url).toBe('https://a.example/new');
    expect(tabs.listeners.size).toBe(0);
  });

  it('notices a page that finished loading before the trigger resolved', async () => {
    const tabs = fakeTabs({ id: 1, status: 'complete' });
    const startedAt = Date.now();
    await runAndSettle({
      tabs: tabs.api,
      trigger: async () => {
        tabs.set({ status: 'loading' });
        tabs.set({ status: 'complete' });
        return 1;
      },
      graceMs: 2000,
      timeoutMs: 2000,
    });
    expect(Date.now() - startedAt).toBeLessThan(1000);
  });

  it('returns after the grace period when nothing loads, and stops listening when the trigger fails', async () => {
    const tabs = fakeTabs({ id: 1, url: 'https://a.example/#x', status: 'complete' });
    expect((await runAndSettle({ tabs: tabs.api, trigger: async () => 1, graceMs: 10 }))?.url).toBe('https://a.example/#x');
    await expect(
      runAndSettle({ tabs: tabs.api, trigger: () => Promise.reject(new Error('Cannot find a next page in history.')) }),
    ).rejects.toThrow('next page in history');
    expect(tabs.listeners.size).toBe(0);
  });
});

describe('settlePage', () => {
  const clock = () => {
    let time = 0;
    return {
      now: () => time,
      sleep: async (ms: number) => {
        time += ms;
      },
    };
  };

  it('follows a click that navigates and asks only the page that arrived', async () => {
    const states: PageTab[] = [
      { id: 1, url: 'https://a.example/1', status: 'loading' },
      { id: 1, url: 'https://a.example/2', status: 'loading' },
      { id: 1, url: 'https://a.example/2', status: 'complete' },
    ];
    const asked: string[] = [];
    let current = states[0];
    const tab = await settlePage({
      ...clock(),
      getTab: async () => (current = states.shift() ?? current),
      askPage: async () => void asked.push(current.url ?? ''),
    });
    expect(tab?.url).toBe('https://a.example/2');
    expect(asked).toEqual(['https://a.example/2']);
  });

  it('settles again when the page navigates while it is being asked', async () => {
    let tab: PageTab = { id: 1, url: 'https://a.example/1', status: 'complete' };
    let asks = 0;
    const settled = await settlePage({
      ...clock(),
      getTab: async () => tab,
      askPage: async () => {
        asks += 1;
        if (asks === 1) tab = { ...tab, url: 'https://a.example/2' };
      },
    });
    expect(settled?.url).toBe('https://a.example/2');
    expect(asks).toBe(2);
  });

  it('gives up on a page that never finishes, never answers or is gone', async () => {
    const loading = { id: 1, status: 'loading' };
    expect(await settlePage({ ...clock(), getTab: async () => loading, askPage: async () => undefined })).toBe(loading);
    const silent = { id: 1, url: 'https://a.example', status: 'complete' };
    expect(await settlePage({ ...clock(), getTab: async () => silent, askPage: () => new Promise(() => undefined) })).toBe(silent);
    expect(await settlePage({ ...clock(), getTab: async () => null, askPage: async () => undefined })).toBeNull();
  });
});

describe('page report', () => {
  it('covers acting methods and leaves reading ones alone', () => {
    expect(changesPage('page/click')).toBe(true);
    expect(changesPage('tabs/open')).toBe(true);
    expect(changesPage('page/snapshot')).toBe(false);
    expect(changesPage('page/inspect')).toBe(false);
  });

  it('follows only a tab the acted page opened in front', () => {
    const before = [{ id: 1, active: false }];
    expect(findOpenedTab(before, [...before, { id: 2, openerTabId: 1, active: true }], 1)?.id).toBe(2);
    expect(findOpenedTab(before, [...before, { id: 2, openerTabId: 1, active: false }], 1)).toBeNull();
    expect(findOpenedTab(before, [...before, { id: 2, active: true }], 1)).toBeNull();
  });

  it('lists elements once and then says they are unchanged', () => {
    const reporter = createPageReporter();
    const page = { tab: { id: 1, title: 'Shop', url: 'https://shop.example/' }, elements: '[e1] button "Buy"' };
    expect(reporter.describe(page)).toBe('Page now: Shop — https://shop.example/\n[e1] button "Buy"');
    expect(reporter.describe(page)).toContain('have not changed so far');
    expect(reporter.describe({ ...page, elements: '[e2] button "Pay"' })).toContain('[e2]');
  });

  it('withholds elements it was not given and marks a cut list and a new tab', () => {
    const reporter = createPageReporter();
    const tab = { id: 5, title: 'Pay', url: 'https://pay.example/', status: 'loading' };
    const text = reporter.describe({ tab, opened: true });
    expect(text).toMatch(/^This opened a new tab \[5\]/);
    expect(text).toContain('still loading');
    expect(text).toContain('Call connector_snapshot');
    const long = Array.from({ length: 900 }, (_, i) => `[e${i}] link "Item"`).join('\n');
    const cut = reporter.describe({ tab, elements: long });
    expect(cut).toContain('The list is cut here');
    expect(cut.length).toBeLessThan(6300);
  });
});
