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

export const DEFAULT_WAIT_READY_TIMEOUT_MS = 20_000;
export const DEFAULT_DOM_QUIET_MS = 300;
export const DEFAULT_NETWORK_QUIET_MS = 500;

/**
 * Detects login wall / 2FA or CAPTCHA / human verification states from lightweight page signals.
 * Never reads or returns credential values.
 */
export function detectPageGate({ url = '', title = '', hasPasswordField = false, hasLoginText = false, hasTwoFactor = false, hasCaptcha = false } = {}) {
  if (hasCaptcha || /\/sorry\/|captcha|challenge|verify you are human|cloudflare|turnstile|recaptcha|hcaptcha/i.test(`${url} ${title}`)) {
    return { blocked: true, code: 'CAPTCHA_DETECTED', reason: 'Human verification (CAPTCHA) detected' };
  }
  if (hasTwoFactor || /\/(2fa|mfa|verify|otp)(\/|$|\?)/i.test(url)) {
    return { blocked: true, code: 'LOGIN_REQUIRED', reason: 'Two-factor verification required' };
  }
  if (hasPasswordField && (hasLoginText || /\/(login|signin|sign-in|auth)(\/|$|\?)/i.test(url))) {
    return { blocked: true, code: 'LOGIN_REQUIRED', reason: 'Login wall detected' };
  }
  return { blocked: false, code: null, reason: '' };
}

/**
 * Waits for commit, DOM readiness, meaningful nodes, and dynamic SPA quiet windows
 * (300 ms DOM quiet + 500 ms significant network quiet, ignoring WebSocket/SSE/long-polling).
 * Simple pages (even 1 heading/button) succeed without requiring 9 controls.
 * LOGIN_REQUIRED and CAPTCHA_DETECTED terminate immediately.
 */
export async function waitReady({
  probe,
  timeoutMs = DEFAULT_WAIT_READY_TIMEOUT_MS,
  domQuietMs = DEFAULT_DOM_QUIET_MS,
  networkQuietMs = DEFAULT_NETWORK_QUIET_MS,
  pollMs = 100,
  sleep = defaultSleep,
  now = Date.now,
}) {
  const started = now();
  const deadline = started + Math.max(200, Number(timeoutMs) || DEFAULT_WAIT_READY_TIMEOUT_MS);
  while (now() <= deadline) {
    const snap = await probe();
    if (!snap) {
      return { ok: false, code: 'DETACHED', error: 'Tab closed while waiting for page', waitedMs: now() - started };
    }
    const gate = detectPageGate(snap.gate || snap);
    if (gate.blocked) {
      return { ok: false, code: gate.code, error: gate.reason, waitedMs: now() - started };
    }
    const domReady = snap.readyState === 'interactive' || snap.readyState === 'complete';
    const hasContent = Number(snap.meaningfulNodes ?? 0) >= 1;
    const domCalm = snap.lastMutationAt === undefined || now() - snap.lastMutationAt >= domQuietMs;
    const netCalm = snap.lastSignificantRequestAt === undefined || now() - snap.lastSignificantRequestAt >= networkQuietMs;
    const noActiveSignificantNet = !Number(snap.inFlightSignificantRequests ?? 0);
    if (domReady && hasContent && domCalm && netCalm && noActiveSignificantNet) {
      return { ok: true, waitedMs: now() - started, url: snap.url || '', title: snap.title || '' };
    }
    await sleep(pollMs);
  }
  return { ok: false, code: 'TIMEOUT', error: `Page did not become ready within ${timeoutMs} ms`, waitedMs: now() - started };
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
