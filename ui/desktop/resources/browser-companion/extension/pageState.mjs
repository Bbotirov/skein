// What a page looks like once an action has taken effect. Browser APIs are passed in, so the
// timing rules can be tested without a browser.

const PAGE_CHANGING_METHODS = new Set([
  'page/click',
  'page/type',
  'page/select',
  'page/press_key',
  'page/double_click',
  'page/right_click',
  'page/drag',
  'page/search_site',
  'tabs/search',
  'tabs/open',
  'tabs/activate',
  'tabs/back',
  'tabs/forward',
  'tabs/reload',
]);

const MAX_ELEMENTS_CHARS = 6000;
const POLL_MS = 100;
const ASK_PAGE_TIMEOUT_MS = 2000;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {string} method */
export function changesPage(method) {
  return PAGE_CHANGING_METHODS.has(method);
}

/**
 * Runs a navigation and resolves with the tab once it has loaded. Listening starts before the
 * trigger: a cached page can finish loading before the trigger's own promise resolves, and a tab
 * still showing the old page reports itself as complete.
 */
export async function runAndSettle({ tabs, trigger, graceMs = 400, timeoutMs = 15_000 }) {
  const seen = new Map();
  let wake = () => undefined;
  const listener = (id, info) => {
    if (info.status !== 'loading' && info.status !== 'complete') return;
    const started = info.status === 'loading' || Boolean(seen.get(id)?.started);
    seen.set(id, { started, complete: info.status === 'complete' });
    wake();
  };
  const until = (done, ms) =>
    new Promise((resolve) => {
      const check = () => {
        if (!done()) return;
        clearTimeout(timer);
        wake = () => undefined;
        resolve(true);
      };
      const timer = setTimeout(() => {
        wake = () => undefined;
        resolve(false);
      }, ms);
      wake = check;
      check();
    });

  tabs.onUpdated.addListener(listener);
  try {
    const tabId = await trigger();
    let started = await until(() => Boolean(seen.get(tabId)?.started), graceMs);
    if (!started) started = (await tabs.get(tabId).catch(() => null))?.status === 'loading';
    if (started) await until(() => Boolean(seen.get(tabId)?.complete), timeoutMs);
    return await tabs.get(tabId).catch(() => null);
  } finally {
    tabs.onUpdated.removeListener(listener);
  }
}

/**
 * Resolves with the tab once it is neither loading nor being redrawn, or null if it is gone.
 * The grace period lets a click start its navigation before the tab is first looked at.
 */
export async function settlePage({
  getTab,
  askPage,
  isReadable = () => true,
  graceMs = 120,
  limitMs = 6000,
  sleep = defaultSleep,
  now = Date.now,
}) {
  const deadline = now() + limitMs;
  await sleep(graceMs);
  let tab = await getTab();
  while (tab && now() < deadline) {
    if (tab.status === 'loading') {
      await sleep(POLL_MS);
      tab = await getTab();
      continue;
    }
    if (!isReadable(tab)) return tab;
    const before = tab.url;
    await Promise.race([askPage().catch(() => undefined), sleep(ASK_PAGE_TIMEOUT_MS)]);
    tab = await getTab();
    if (tab && tab.status !== 'loading' && tab.url === before) return tab;
  }
  return tab;
}

/** The tab a click opened, if that tab is now the one in front. */
export function findOpenedTab(before, after, openerId) {
  const known = new Set(before.map((tab) => tab.id));
  return after.find((tab) => !known.has(tab.id) && tab.openerTabId === openerId && tab.active) || null;
}

/** Turns page states into the text the model reads after an action, for one turn. */
export function createPageReporter() {
  const lastElements = new Map();
  return {
    remember(tabId, elements) {
      lastElements.set(tabId, elements);
    },
    /** @param {{tab: {id?: number, title?: string, url?: string, status?: string}, opened?: boolean, elements?: string}} page */
    describe(page) {
      const { tab, opened, elements } = page;
      const lines = [`Page now: ${tab.title || '(untitled)'} — ${tab.url || ''}`];
      if (opened) lines.unshift(`This opened a new tab [${tab.id}]; the next actions apply to it.`);
      if (tab.status === 'loading') lines.push('The page is still loading.');
      if (typeof elements !== 'string') {
        lines.push('Call connector_snapshot to see its elements.');
      } else if (lastElements.get(tab.id) === elements) {
        lines.push('Its interactive elements have not changed so far.');
      } else {
        lastElements.set(tab.id, elements);
        const cut = elements.length > MAX_ELEMENTS_CHARS;
        const shown = cut ? elements.slice(0, elements.lastIndexOf('\n', MAX_ELEMENTS_CHARS)) : elements;
        lines.push(shown || 'No interactive elements.');
        if (cut) lines.push('The list is cut here; call connector_snapshot for all of it.');
      }
      return lines.join('\n');
    },
  };
}
