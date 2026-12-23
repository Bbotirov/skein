// S23: page side of the Skein Browser Connector. Runs in an isolated world on http(s) pages.
(() => {
  if (window.__skeinConnectorLoaded) return;
  window.__skeinConnectorLoaded = true;
  const cursor = globalThis.__skeinCursor;
  const input = globalThis.__skeinInput;

  // A ref names one element for the whole life of the document. The random thousand keeps a ref
  // taken on the previous page from matching an element here.
  const refs = new Map();
  const refByElement = new WeakMap();
  let refSeq = (1 + Math.floor(Math.random() * 999)) * 1000;
  const OBS = { console: [], network: [] };
  const OBS_LIMIT = 160;
  let lastMutationAt = Date.now();
  try {
    const readyObs = new MutationObserver((changes) => {
      if (changes.some((m) => !cursor?.isOwn?.(m.target))) lastMutationAt = Date.now();
    });
    readyObs.observe(document.documentElement || document, { childList: true, subtree: true });
  } catch {
    // document may not be ready in minimal test shims
  }
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.__skeinObserver !== 1) return;
    const bucket = data.kind === 'console' ? OBS.console : data.kind === 'network' ? OBS.network : null;
    if (!bucket) return;
    bucket.push(data.entry);
    if (bucket.length > OBS_LIMIT) bucket.splice(0, bucket.length - OBS_LIMIT);
  });
  const INTERACTIVE =
    'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="option"], [role="combobox"], [role="textbox"], [role="tab"], [role="menuitem"], summary, [contenteditable="true"], [contenteditable=""], [tabindex]:not([tabindex="-1"])';
  const COMPACT_LIMIT = 80;
  const FULL_LIMIT = 250;
  const SECRET_FIELD = /pass|secret|token|cvv|cvc|card|iban|otp|one-time|pin\b/i;

  /** Elements of the page and of the open shadow roots in it, which querySelectorAll does not enter. */
  function queryAll(selector, root = document) {
    const found = [...root.querySelectorAll(selector)];
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) found.push(...queryAll(selector, el.shadowRoot));
    return found;
  }

  function queryFirst(selector) {
    return document.querySelector(selector) || queryAll(selector)[0] || null;
  }

  function visible(el) {
    if (!(el instanceof HTMLElement)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1;
  }

  function labelOf(el) {
    const aria = el.getAttribute('aria-label');
    if (aria) return aria.trim();
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const parts = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent || '')
        .join(' ')
        .trim();
      if (parts) return parts;
    }
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      if (el.labels && el.labels.length) return (el.labels[0].textContent || '').trim().slice(0, 120);
      const placeholder = el.getAttribute('placeholder');
      if (placeholder) return placeholder.trim();
      if (el.name) return el.name;
    }
    if (el instanceof HTMLImageElement && el.alt) return el.alt.trim();
    return (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120);
  }

  function roleOf(el) {
    const role = el.getAttribute('role');
    if (role) return role;
    const tag = el.tagName.toLowerCase();
    if (tag === 'a') return 'link';
    if (tag === 'button') return 'button';
    if (tag === 'select') return 'combobox';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'input') {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      if (type === 'submit' || type === 'button' || type === 'image') return 'button';
      return 'textbox';
    }
    return tag;
  }

  function isOnScreen(el) {
    const rect = el.getBoundingClientRect();
    return rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth;
  }

  /** What is on screen comes first when not everything fits; the order of the page is kept. */
  function pickNodes(nodes, limit) {
    if (nodes.length <= limit) return nodes;
    const onScreen = nodes.filter(isOnScreen).slice(0, limit);
    const chosen = new Set(onScreen);
    for (const el of nodes) {
      if (chosen.size >= limit) break;
      chosen.add(el);
    }
    return nodes.filter((el) => chosen.has(el));
  }

  function forgetGoneRefs() {
    for (const [ref, el] of refs) if (!el.isConnected) refs.delete(ref);
  }

  function refOf(el) {
    let ref = refByElement.get(el);
    if (!ref) {
      refSeq += 1;
      ref = `e${refSeq}`;
      refByElement.set(el, ref);
    }
    refs.set(ref, el);
    return ref;
  }

  function elementByRef(ref) {
    const el = refs.get(cleanRef(ref));
    return el?.isConnected ? el : null;
  }

  function cleanRef(ref) {
    return String(ref).trim().replace(/^@/, '');
  }

  function makeCodedError(code, message, { hint = '', retryable = false, obstacle = undefined } = {}) {
    const err = new Error(message);
    err.code = code;
    err.hint = hint;
    err.retryable = retryable;
    if (obstacle !== undefined) err.obstacle = obstacle;
    return err;
  }

  function safeObstacleInfo(el) {
    if (!el || !(el instanceof HTMLElement)) return null;
    return {
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') || '',
      label: (el.getAttribute('aria-label') || el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80),
    };
  }

  function findElement({ ref, selector, text }) {
    if (ref) {
      const el = elementByRef(ref);
      if (!el) {
        throw makeCodedError(
          'ELEMENT_STALE',
          `Element ${cleanRef(ref)} is no longer on this page. Take a new connector_snapshot and use a ref from it.`,
          { hint: 'Take a fresh snapshot and retry with the new ref.', retryable: true },
        );
      }
      return el;
    }
    if (selector) {
      try {
        return queryFirst(selector);
      } catch {
        return null;
      }
    }
    if (text) return findByText(text);
    return null;
  }

  function findByText(text) {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const needle = norm(text);
    if (!needle) return null;
    const controls = queryAll(INTERACTIVE).filter(visible);
    const namesOf = (el) => [norm(el.innerText || el.textContent), norm(labelOf(el))];
    const exact = controls.find((el) => namesOf(el).includes(needle));
    if (exact) return exact;
    const partial = controls.filter((el) => namesOf(el).some((name) => name.includes(needle)));
    if (partial.length) return partial.reduce((best, el) => (namesOf(el)[0].length < namesOf(best)[0].length ? el : best));
    const plain = queryAll('body *').filter((el) => !el.children.length && visible(el) && norm(el.textContent).includes(needle));
    return plain.find((el) => norm(el.textContent) === needle) || plain[0] || null;
  }

  function describe(el) {
    if (!el) return null;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    const text = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 200);
    const form = el.closest('form');
    const formSubmit =
      (tag === 'input' && (type === 'submit' || type === 'image')) ||
      (tag === 'button' && (type === 'submit' || (!type && Boolean(form)))) ||
      Boolean(el.getAttribute('form')) ||
      /submit|send|pay|buy|purchase|order|confirm|delete|remove|transfer|withdraw|sign in|log in|login|continue/i.test(labelOf(el));
    return {
      tag,
      type,
      label: labelOf(el),
      text,
      role: roleOf(el),
      href: el instanceof HTMLAnchorElement ? el.href : '',
      formSubmit,
      passwordField: tag === 'input' && type === 'password',
      disabled: input.isDisabled(el),
      valueLength: el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value.length : 0,
    };
  }

  /** The element of an action; `expectLabel` is what the user agreed to in the confirm dialog. */
  function findTarget(params) {
    const el = findElement(params);
    if (el && typeof params.expectLabel === 'string' && labelOf(el) !== params.expectLabel) {
      throw new Error('This element changed after it was confirmed, so nothing was done. Take a new connector_snapshot.');
    }
    return el;
  }

  function pageLinks() {
    const out = [];
    for (const a of document.querySelectorAll('a[href]')) {
      if (out.length >= 200) break;
      const text = (a.innerText || a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 160);
      if (!text) continue;
      try {
        out.push({ text, url: new URL(a.href, location.href).toString() });
      } catch {
        // ignore malformed href
      }
    }
    return out;
  }

  function pageText() {
    if (!document.body) return '';
    return (document.body.innerText || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 50000);
  }

  const MARKDOWN_LIMIT = 50000;
  const SKIPPED_TAGS = new Set(['script', 'style', 'noscript', 'svg', 'canvas', 'iframe', 'nav', 'footer', 'template', 'select', 'button']);

  function pageMarkdown() {
    const lines = [];
    let size = 0;
    const push = (text) => {
      const line = text.trim();
      if (!line) return;
      lines.push(line);
      size += line.length + 2;
    };
    const textOf = (el) => (el.innerText || '').trim();
    const walk = (el) => {
      if (size > MARKDOWN_LIMIT || !(el instanceof HTMLElement)) return;
      const tag = el.tagName.toLowerCase();
      if (SKIPPED_TAGS.has(tag)) return;
      if (/^h[1-6]$/.test(tag)) push(`${'#'.repeat(Number(tag[1]))} ${textOf(el)}`);
      else if (tag === 'li') push(`- ${textOf(el)}`);
      else if (tag === 'pre') push(`\`\`\`\n${textOf(el)}\n\`\`\``);
      else if (tag === 'table') {
        push([...el.rows].map((row) => `| ${[...row.cells].map((cell) => textOf(cell).replace(/\s+/g, ' ')).join(' | ')} |`).join('\n'));
      } else if (tag === 'p' || hasOwnText(el)) push(textOf(el));
      else for (const child of el.children) walk(child);
    };
    const roots = [...document.querySelectorAll('article, main')].filter((el) => !el.parentElement?.closest('article, main'));
    for (const root of roots.length ? roots : [document.body]) if (root) walk(root);
    return lines.join('\n\n').slice(0, MARKDOWN_LIMIT);
  }

  function hasOwnText(el) {
    return [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
  }

  /** The state a person sees on a control. Secrets stay on the page. */
  function stateOf(el) {
    const state = [];
    if (input.isDisabled(el)) state.push('disabled');
    const isToggle = el instanceof HTMLInputElement && ['checkbox', 'radio'].includes(el.type);
    if (isToggle ? el.checked : el.getAttribute('aria-checked') === 'true') state.push('checked');
    if (el.getAttribute('aria-selected') === 'true') state.push('selected');
    const expanded = el.getAttribute('aria-expanded');
    if (expanded) state.push(expanded === 'true' ? 'expanded' : 'collapsed');
    if (el instanceof HTMLSelectElement) state.push(`value: "${(el.selectedOptions[0]?.textContent || '').trim().slice(0, 60)}"`);
    else if (input.isTextField(el) && !isToggle && el.value && !['submit', 'button', 'image', 'file'].includes(el.type)) {
      const about = [el.type, el.name, el.id, el.autocomplete, labelOf(el)].join(' ');
      state.push(SECRET_FIELD.test(about) ? 'filled, value hidden' : `value: "${el.value.replace(/\s+/g, ' ').slice(0, 60)}"`);
    }
    return state.length ? ` [${state.join(', ')}]` : '';
  }

  function snapshot(mode = 'compact') {
    forgetGoneRefs();
    const full = mode === 'full';
    const limit = full ? FULL_LIMIT : COMPACT_LIMIT;
    const nodes = queryAll(INTERACTIVE).filter(visible);
    const lines = [];
    for (const el of pickNodes(nodes, limit)) {
      const ref = refOf(el);
      const info = describe(el);
      let line = `[${ref}] ${info.role} "${info.label}"`;
      if (info.href) line += ` -> ${info.href}`;
      if (info.passwordField) line += ' (password field, value hidden)';
      else line += stateOf(el);
      if (info.formSubmit) line += ' (submit-like)';
      lines.push(line);
    }
    const truncated = nodes.length > limit;
    if (truncated) {
      const hint = full ? 'scroll and take a new snapshot to see them' : 'use mode "full" to see more, or scroll';
      lines.push(`… ${nodes.length - limit} more interactive element(s); ${hint}`);
    }
    for (const frame of [...document.querySelectorAll('iframe[src]')].filter(visible).slice(0, 5)) {
      if (/^https?:/.test(frame.src)) lines.push(`(embedded frame, not readable from here: ${frame.src.slice(0, 200)})`);
    }
    return { refs: lines.join('\n'), count: nodes.length, mode: full ? 'full' : 'compact', truncated };
  }

  function bringIntoView(el) {
    el.scrollIntoView({ block: isTallerThanScreen(el) ? 'start' : 'center', inline: 'nearest', behavior: 'instant' });
  }

  function isTallerThanScreen(el) {
    return el.getBoundingClientRect().height > window.innerHeight;
  }

  function fullyOnScreen(el) {
    const rect = el.getBoundingClientRect();
    return rect.top >= 0 && rect.left >= 0 && rect.bottom <= window.innerHeight && rect.right <= window.innerWidth;
  }

  function highlight(el) {
    if (!fullyOnScreen(el)) bringIntoView(el);
    cursor.ring(el.getBoundingClientRect());
  }

  /** Brings the agent's pointer to the element; the element is looked up again after the way there. */
  async function approach(params, what = 'Element') {
    const el = findTarget(params);
    if (!el) throw new Error(`${what} not found`);
    highlight(el);
    await cursor.moveTo(input.hitTarget(el, INTERACTIVE).point);
    const live = el.isConnected ? el : findTarget(params);
    if (!live?.isConnected) throw new Error(`${what} left the page before the action. Take a new connector_snapshot.`);
    if (typeof params.expectLabel === 'string') findTarget(params);
    const hit = input.hitTarget(live, INTERACTIVE);
    input.hoverAt(hit.target, hit.point);
    return { el: live, ...hit };
  }

  function refuseDisabled(el) {
    if (input.isDisabled(el)) {
      throw makeCodedError('NOT_INTERACTIVE', `"${labelOf(el)}" is disabled, so nothing was done.`, {
        hint: 'Wait until the element is enabled before interacting.',
        retryable: false,
      });
    }
  }

  function refuseOccluded(coveredBy) {
    if (!coveredBy) return;
    const obstacle = safeObstacleInfo(coveredBy);
    const desc = obstacle?.label || obstacle?.role || obstacle?.tag || 'overlay';
    throw makeCodedError(
      'ELEMENT_OCCLUDED',
      `Target element is occluded by "${desc}". No click was dispatched.`,
      {
        hint: 'Dismiss or close the covering banner/modal before clicking the target.',
        retryable: false,
        obstacle,
      },
    );
  }

  const where = () => ({ url: location.href, title: document.title });
  const coverNote = (coveredBy) => (coveredBy ? { coveredBy: labelOf(coveredBy) || coveredBy.tagName.toLowerCase() } : {});

  function findSearchField() {
    const nodes = queryAll('input, textarea, [role="searchbox"], [contenteditable="true"], [contenteditable=""]');
    let best = null;
    let bestScore = 0;
    for (const el of nodes) {
      if (!(el instanceof HTMLElement)) continue;
      if (el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('disabled') || el.hasAttribute('readonly')) continue;
      if (el instanceof HTMLInputElement) {
        const t = (el.type || 'text').toLowerCase();
        if (['hidden', 'password', 'checkbox', 'radio', 'file', 'submit', 'button', 'image', 'range', 'color', 'date', 'number'].includes(t)) continue;
      }
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 12) continue;
      const attrs = [el.getAttribute('role'), el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.getAttribute('name'), el.getAttribute('id'), el.getAttribute('class'), el.getAttribute('title')]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      let score = 0;
      if (el instanceof HTMLInputElement && (el.getAttribute('type') || '').toLowerCase() === 'search') score += 6;
      if ((el.getAttribute('role') || '').toLowerCase() === 'searchbox') score += 6;
      if (/search|поиск|найти|искать/.test(attrs)) score += 4;
      if (el.closest('[role="search"]')) score += 3;
      const form = el.closest('form');
      if (form && /search|поиск|найти/i.test(`${form.getAttribute('action') || ''} ${form.getAttribute('role') || ''} ${form.getAttribute('class') || ''} ${form.getAttribute('id') || ''}`)) score += 3;
      if (el === document.activeElement) score += 1;
      if (rect.top >= -20 && rect.top < window.innerHeight && rect.left >= -20 && rect.left < window.innerWidth) score += 2;
      if ((el instanceof HTMLTextAreaElement || el.isContentEditable) && score < 6) score -= 4;
      if (score > bestScore) {
        bestScore = score;
        best = el;
      }
    }
    return bestScore >= 4 ? best : null;
  }

  const SEARCH_WORD = /search|поиск|найти|искать/i;

  /** Many sites show only a button, and the field comes after a click on it. Links are left out: they lead to another page. */
  function findSearchOpener() {
    let best = null;
    let bestScore = 0;
    for (const el of queryAll('button, summary, [role="button"], input[readonly]')) {
      if (!visible(el) || input.isDisabled(el)) continue;
      const label = labelOf(el);
      const marks = [el.id, el.className, el.getAttribute('title'), el.getRootNode().host?.localName].filter((v) => typeof v === 'string').join(' ');
      if (label.length > 60 || !SEARCH_WORD.test(`${label} ${marks}`)) continue;
      const rect = el.getBoundingClientRect();
      let score = 1;
      if (SEARCH_WORD.test(label)) score += 3;
      if (el.closest('header, nav, [role="search"], [role="banner"]')) score += 3;
      if (rect.top >= 0 && rect.top < 120) score += 2;
      if (/clear|close|advanced|filter|очист|закры|фильтр/i.test(`${label} ${marks}`)) score -= 6;
      if (score > bestScore) {
        bestScore = score;
        best = el;
      }
    }
    return best;
  }

  async function reachSearchField() {
    const field = findSearchField();
    if (field) return field;
    const opener = findSearchOpener();
    if (!opener) return null;
    highlight(opener);
    const { point, target } = input.hitTarget(opener, INTERACTIVE);
    await cursor.moveTo(point);
    cursor.press();
    input.click(target, point);
    for (const deadline = Date.now() + 2500; Date.now() < deadline; ) {
      await new Promise((resolve) => setTimeout(resolve, 60));
      const opened = findSearchField();
      if (opened) return opened;
    }
    return null;
  }

  const textIn = (el) => (el.isContentEditable ? el.innerText : el.value) ?? '';

  /** Pages often swap a plain field for a live one on first focus, so the text is checked in the field that stayed. */
  async function typeQuery(query) {
    let el = await reachSearchField();
    if (!el) throw new Error('No search field found on this page');
    for (let attempt = 0; attempt < 3; attempt++) {
      highlight(el);
      await cursor.moveTo(input.centerOf(el));
      cursor.press();
      await input.typeText(el, query);
      await new Promise((resolve) => setTimeout(resolve, 80));
      if (el.isConnected && textIn(el).trim() === query) return el;
      el = findSearchField() ?? el;
    }
    throw new Error('The search field did not keep the text. Take a connector_snapshot and type into it with connector_type.');
  }

  function pressEnter(el) {
    const init = input.keyInit('Enter');
    const goesOn = input.keyDown(el, init) && input.keyPress(el, init);
    input.keyUp(el, init);
    return goesOn;
  }

  function submitSearch(el) {
    const form = el.closest('form');
    const via = form ? 'form' : 'enter';
    setTimeout(() => {
      try {
        if (!pressEnter(el)) return;
        if (form) {
          try {
            form.requestSubmit();
            return;
          } catch {
            const submitBtn = form.querySelector('button[type="submit"], input[type="submit"], button:not([type])');
            if (submitBtn instanceof HTMLElement) {
              submitBtn.click();
              return;
            }
          }
        }
        const scope = el.closest('[role="search"]') || el.parentElement;
        const btn =
          scope &&
          scope.querySelector(
            'button[type="submit"], button[aria-label*="earch" i], button[aria-label*="оиск" i], button[aria-label*="айти" i], button[title*="earch" i], button[title*="оиск" i]',
          );
        if (btn instanceof HTMLElement) btn.click();
      } catch {
        // the page may have navigated already
      }
    }, 40);
    return via;
  }

  function reply(fn) {
    try {
      const result = fn();
      return Promise.resolve(result);
    } catch (err) {
      return Promise.reject(err);
    }
  }

  function rectOf(el) {
    const rect = el.getBoundingClientRect();
    return {
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
      left: Math.round(rect.left),
      top: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
  }

  function visibleTextMatch(text) {
    const needle = String(text ?? '').trim().toLowerCase();
    if (!needle) return true;
    // Never fall back to document.body.textContent: on an empty SPA shell it matches inline <script> source.
    const body = (document.body?.innerText ?? '').toLowerCase();
    return body.includes(needle);
  }

  async function waitForCondition(params) {
    const state = params.state === 'gone' ? 'gone' : params.state === 'hidden' ? 'hidden' : 'visible';
    const timeoutMs = Math.min(Math.max(Number(params.timeoutMs) || 5000, 100), 25000);
    const selector = typeof params.selector === 'string' ? params.selector.trim() : '';
    const ref = typeof params.ref === 'string' ? params.ref.trim() : '';
    const text = typeof params.text === 'string' ? params.text : '';
    if (!selector && !ref && !text.trim()) throw makeCodedError('ELEMENT_NOT_FOUND', 'wait_for needs a selector, ref or text');
    if (selector) {
      try {
        document.querySelector(selector);
      } catch {
        throw makeCodedError('ELEMENT_NOT_FOUND', 'Invalid selector');
      }
    }
    const started = Date.now();
    const check = () => {
      if (selector) {
        const el = queryFirst(selector);
        if (state === 'gone') return !el;
        const present = Boolean(el && visible(el));
        return state === 'visible' ? present : !present;
      }
      if (ref) {
        const el = elementByRef(ref);
        if (state === 'gone') return !el;
        const present = Boolean(el && visible(el));
        return state === 'visible' ? present : !present;
      }
      const found = visibleTextMatch(text);
      return state === 'visible' ? found : !found;
    };
    if (check()) {
      return { condition: state, target: selector || ref || text.slice(0, 80), waitedMs: Date.now() - started, url: location.href, title: document.title };
    }
    return await new Promise((resolve, reject) => {
      let done = false;
      const cleanup = () => {
        done = true;
        observer.disconnect();
        clearInterval(poller);
        clearTimeout(timer);
      };
      const test = () => {
        if (done) return;
        if (check()) {
          cleanup();
          resolve({ condition: state, target: selector || ref || text.slice(0, 80), waitedMs: Date.now() - started, url: location.href, title: document.title });
        }
      };
      const observer = new MutationObserver(test);
      observer.observe(document, { childList: true, subtree: true, attributes: true, characterData: true });
      const poller = setInterval(test, 100);
      const timer = setTimeout(() => {
        if (done) return;
        cleanup();
        reject(makeCodedError('TIMEOUT', `Timed out after ${timeoutMs} ms waiting for ${state}: ${selector || ref || text.slice(0, 80)}`, { retryable: true }));
      }, timeoutMs);
    });
  }

  const QUIET_MS = 150;
  const QUIET_LIMIT_MS = 1200;

  /** Resolves once the page stops changing, so a snapshot shows the result of the last action. */
  function waitForQuiet({ quietMs = QUIET_MS, limitMs = QUIET_LIMIT_MS } = {}) {
    return new Promise((resolve) => {
      const finish = (quiet) => {
        observer.disconnect();
        clearTimeout(quietTimer);
        clearTimeout(limitTimer);
        resolve({ quiet, url: location.href, title: document.title });
      };
      const isOwnChange = (m) => cursor.isOwn(m.target) || (m.type === 'childList' && [...m.addedNodes, ...m.removedNodes].every(cursor.isOwn));
      const observer = new MutationObserver((changes) => {
        if (changes.every(isOwnChange)) return;
        clearTimeout(quietTimer);
        quietTimer = setTimeout(() => finish(true), quietMs);
      });
      let quietTimer = setTimeout(() => finish(true), quietMs);
      const limitTimer = setTimeout(() => finish(false), limitMs);
      observer.observe(document, { childList: true, subtree: true, attributes: true, characterData: true });
    });
  }

  function readConsole(params) {
    const limit = Math.min(Math.max(Number(params.limit) || 60, 1), 200);
    const level = typeof params.level === 'string' ? params.level.toLowerCase() : '';
    let entries = OBS.console.slice();
    if (level && level !== 'all') entries = entries.filter((e) => e.level === level);
    entries = entries.slice(-limit);
    const text = entries.length
      ? entries.map((e) => `${new Date(e.at).toISOString().slice(11, 19)} [${e.level}] ${e.text}`).join('\n')
      : '(no console messages captured since page load)';
    return { entries, count: entries.length, text, note: 'Captured from the top frame since document_start; no stack traces or network bodies.' };
  }

  function readNetwork(params) {
    const limit = Math.min(Math.max(Number(params.limit) || 60, 1), 200);
    const type = typeof params.type === 'string' ? params.type.toLowerCase() : '';
    let entries = OBS.network.slice();
    if (type && type !== 'all') entries = entries.filter((e) => String(e.type || '').toLowerCase() === type);
    entries = entries.slice(-limit);
    const text = entries.length
      ? entries.map((e) => `${e.method || 'GET'} ${e.status ?? '?'} ${e.type || 'request'} ${e.url}${typeof e.durationMs === 'number' ? ` (${e.durationMs}ms)` : ''}`).join('\n')
      : '(no network requests captured since page load)';
    return {
      entries,
      count: entries.length,
      text,
      note: 'Read-only metadata from fetch/XHR wrappers and PerformanceObserver resources; no headers or bodies.',
    };
  }

  function extractData(params) {
    const hasTarget = Boolean(params.selector || params.ref);
    let root = document.body || document.documentElement;
    if (hasTarget) {
      root = findElement({ selector: params.selector, ref: params.ref });
      if (!root) throw new Error('Element not found');
    }
    if (!root) throw new Error('Page is empty');
    const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const text = cleanMultiline(root.innerText || root.textContent || '').slice(0, 12000);
    const links = [];
    for (const a of root.querySelectorAll('a[href]')) {
      if (links.length >= 150) break;
      const label = clean(a.innerText || a.textContent || a.getAttribute('aria-label') || '').slice(0, 160);
      try {
        links.push({ text: label, url: new URL(a.href, location.href).toString() });
      } catch {
        // ignore malformed href
      }
    }
    const tables = [...root.querySelectorAll('table')].slice(0, 15).map((table) => ({
      rows: [...table.querySelectorAll('tr')].slice(0, 100).map((tr) =>
        [...tr.querySelectorAll('th, td')].slice(0, 30).map((cell) => clean(cell.innerText || cell.textContent || '').slice(0, 200)),
      ),
    }));
    const fields = [...root.querySelectorAll('input:not([type="hidden" i]), textarea, select, [contenteditable="true"]')]
      .slice(0, 150)
      .map((el) => {
        const tag = el.tagName.toLowerCase();
        const liveType = String(el.type || '').toLowerCase();
        if (tag === 'input' && liveType === 'hidden') return null;
        const type = (liveType || (el.getAttribute('type') || (tag === 'select' ? 'select' : tag === 'textarea' ? 'textarea' : 'text'))).toLowerCase();
        const password = tag === 'input' && (liveType === 'password' || type === 'password');
        const field = {
          tag,
          type,
          name: el.getAttribute('name') || '',
          id: el.id || '',
          label: labelOf(el),
          placeholder: el.getAttribute('placeholder') || '',
          required: Boolean(el.required),
          disabled: Boolean(el.disabled),
          password,
        };
        if (password) {
          field.value = '';
          field.valueLength = el.value.length;
        } else if (tag === 'select') {
          field.value = el.value;
          field.options = [...el.options].slice(0, 40).map((o) => ({ value: o.value, text: clean(o.textContent).slice(0, 80), selected: o.selected }));
        } else if (tag === 'input' && (type === 'checkbox' || type === 'radio')) {
          field.checked = Boolean(el.checked);
          field.value = String(el.value || '').slice(0, 200);
        } else if (tag === 'input' || tag === 'textarea') {
          field.value = String(el.value || '').slice(0, 300);
        } else {
          field.value = clean(el.innerText || el.textContent || '').slice(0, 300);
        }
        return field;
      })
      .filter(Boolean);
    const summary = [
      `Title: ${document.title}`,
      `URL: ${location.href}`,
      `Text (${text.length} chars):\n${text.slice(0, 2500)}${text.length > 2500 ? '\n…' : ''}`,
      `Links (${links.length}):\n${links.slice(0, 25).map((l) => `- ${l.text || '(no text)'} — ${l.url}`).join('\n')}`,
      `Tables (${tables.length}):\n${tables.slice(0, 3).map((t, i) => `#${i + 1}: ${t.rows.length} rows`).join('\n')}`,
      `Fields (${fields.length}):\n${fields.slice(0, 25).map((f) => `- ${f.tag}${f.type ? `[${f.type}]` : ''} "${f.label}" name=${f.name || '-'}${f.password ? ' (password value hidden)' : ''}`).join('\n')}`,
    ].join('\n');
    return { title: document.title, url: location.href, text, links, tables, fields, text_summary: summary.slice(0, 14000) };
  }

  function cleanMultiline(s) {
    return String(s || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  }

  function parseKeySpec(rawKey, rawModifiers) {
    let key = String(rawKey ?? '').trim();
    if (!key) throw new Error('key is required');
    const mods = new Set((Array.isArray(rawModifiers) ? rawModifiers : []).map((m) => String(m).toLowerCase()));
    const parts = key.split('+').map((s) => s.trim()).filter(Boolean);
    if (parts.length > 1) {
      key = parts[parts.length - 1];
      for (const p of parts.slice(0, -1)) {
        const lower = p.toLowerCase();
        if (lower === 'ctrl' || lower === 'control') mods.add('control');
        else if (lower === 'alt' || lower === 'option') mods.add('alt');
        else if (lower === 'shift') mods.add('shift');
        else if (lower === 'meta' || lower === 'cmd' || lower === 'command') mods.add('meta');
      }
    }
    const special = {
      enter: 'Enter',
      escape: 'Escape',
      esc: 'Escape',
      tab: 'Tab',
      space: ' ',
      arrowup: 'ArrowUp',
      arrowdown: 'ArrowDown',
      arrowleft: 'ArrowLeft',
      arrowright: 'ArrowRight',
      backspace: 'Backspace',
      delete: 'Delete',
      home: 'Home',
      end: 'End',
      pageup: 'PageUp',
      pagedown: 'PageDown',
    };
    const normalized = special[key.toLowerCase()] || key;
    return {
      key: normalized,
      ctrlKey: mods.has('control') || mods.has('ctrl'),
      altKey: mods.has('alt'),
      shiftKey: mods.has('shift'),
      metaKey: mods.has('meta'),
    };
  }

  function activeElement() {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el instanceof HTMLElement && el !== document.body ? el : null;
  }

  function moveFocus(shift) {
    const focusable = queryAll(INTERACTIVE).filter((el) => visible(el) && !input.isDisabled(el));
    if (!focusable.length) return null;
    const index = focusable.indexOf(activeElement());
    const nextIndex = index < 0 ? (shift ? focusable.length - 1 : 0) : (index + (shift ? -1 : 1) + focusable.length) % focusable.length;
    const next = focusable[nextIndex];
    if (next instanceof HTMLElement) next.focus();
    return next;
  }

  const EDIT_KEYS = new Set(['Backspace', 'Delete']);
  const CARET_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End']);
  const CHOICE_STEP = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

  /** What a browser does by itself on a real key press and does not do on a dispatched one. */
  function plainKeyAction(active, key) {
    const isText = input.isTextField(active) && !['checkbox', 'radio', 'button', 'submit', 'range', 'file'].includes(active.type);
    if (isText || active.isContentEditable) {
      if (isText && (active.readOnly || active.disabled)) return '';
      if (key.length === 1 || EDIT_KEYS.has(key)) {
        if (isText) input.editField(active, key);
        else input.editContent(key);
        return 'edit';
      }
      if (isText && CARET_KEYS.has(key)) {
        input.moveCaret(active, key);
        return 'caret';
      }
      return '';
    }
    if (key === 'Escape') {
      const dialog = [...document.querySelectorAll('dialog:modal')].pop();
      if (!dialog || !dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) return '';
      dialog.close();
      return 'close-dialog';
    }
    if (active instanceof HTMLSelectElement && CHOICE_STEP[key]) {
      const next = active.options[active.selectedIndex + CHOICE_STEP[key]];
      if (!next) return '';
      input.chooseOption(active, next.value);
      return 'select';
    }
    return scrollByKey(key) ? 'scroll' : '';
  }

  function scrollByKey(key) {
    const page = window.innerHeight * 0.9;
    const top = { PageDown: page, ' ': page, PageUp: -page, ArrowDown: 40, ArrowUp: -40, End: 1e7, Home: -1e7 }[key];
    const left = { ArrowRight: 40, ArrowLeft: -40 }[key];
    if (!top && !left) return false;
    input.pickScroller(left || 0, top || 0).scrollBy({ top: top || 0, left: left || 0, behavior: 'instant' });
    return true;
  }

  function pressKey(params) {
    if (params.expectOrigin && params.expectOrigin !== location.origin) {
      throw new Error('The page changed to another site after the key was confirmed, so it was not pressed.');
    }
    const spec = parseKeySpec(params.key, params.modifiers);
    if (params.ref || params.selector || params.text) {
      const target = findElement(params);
      if (!target) throw new Error('Key target not found');
      if (target instanceof HTMLElement) target.focus();
    }
    const active = activeElement() || document.body;
    const hasModifier = spec.ctrlKey || spec.altKey || spec.metaKey;
    const init = input.keyInit(spec.key, { ctrlKey: spec.ctrlKey, altKey: spec.altKey, shiftKey: spec.shiftKey, metaKey: spec.metaKey });
    let notPrevented = input.keyDown(active, init);
    let defaultAction = '';
    if (notPrevented && !hasModifier && (spec.key.length === 1 || spec.key === 'Enter')) notPrevented = input.keyPress(active, init);
    if (notPrevented) {
      const lower = spec.key.toLowerCase();
      if ((spec.ctrlKey || spec.metaKey) && lower === 'a') {
        input.selectAll(active);
        defaultAction = 'select-all';
      } else if (spec.key === 'Tab' && !spec.ctrlKey && !spec.altKey && !spec.metaKey) {
        const focused = moveFocus(spec.shiftKey);
        defaultAction = focused ? `focus:${focused.tagName.toLowerCase()}` : '';
      } else if (spec.key === 'Enter' && (active instanceof HTMLTextAreaElement || active.isContentEditable)) {
        if (!hasModifier) {
          defaultAction = 'newline';
          if (active instanceof HTMLTextAreaElement) input.editField(active, 'Enter');
          else input.editContent('Enter');
        }
      } else if (spec.key === 'Enter' && !spec.shiftKey) {
        if (active instanceof HTMLButtonElement || (active instanceof HTMLInputElement && ['submit', 'button', 'image'].includes((active.type || '').toLowerCase())) || active.getAttribute('role') === 'button') {
          active.click();
          defaultAction = 'click';
        } else if (active instanceof HTMLInputElement && active.closest('form') && !spec.ctrlKey && !spec.metaKey && !spec.altKey) {
          active.closest('form')?.requestSubmit();
          defaultAction = 'submit';
        } else if (active instanceof HTMLAnchorElement) {
          active.click();
          defaultAction = 'click';
        }
      } else if (spec.key === ' ' && (active instanceof HTMLButtonElement || active.getAttribute('role') === 'button' || (active instanceof HTMLInputElement && ['checkbox', 'radio'].includes((active.type || '').toLowerCase())))) {
        active.click();
        defaultAction = 'click';
      } else if (!hasModifier) {
        defaultAction = plainKeyAction(active, spec.key);
      }
    }
    input.keyUp(active, init);
    const nowActive = activeElement();
    return {
      key: spec.key,
      modifiers: [spec.ctrlKey ? 'Ctrl' : '', spec.altKey ? 'Alt' : '', spec.shiftKey ? 'Shift' : '', spec.metaKey ? 'Meta' : ''].filter(Boolean),
      target: nowActive ? describe(nowActive) : null,
      prevented: !notPrevented,
      defaultAction,
      url: location.href,
      title: document.title,
    };
  }

  const HANDLERS = {
    'page/context': () =>
      reply(() => ({
        title: document.title,
        url: location.href,
        origin: location.origin,
        selection: String(window.getSelection()?.toString() || '').slice(0, 6000),
        text: pageText(),
        markdown: pageMarkdown(),
        links: pageLinks(),
      })),
    'page/snapshot': (params) => reply(() => snapshot(params.mode)),
    'page/search_results': () => reply(() => {
      const links = [];
      const seen = new Set();
      for (const heading of document.querySelectorAll('a h3, h2 a, h3 a, a[data-testid="result-title-a"], a.result__a')) {
        const a = heading.closest('a');
        if (!a || !/^https?:$/.test(a.protocol) || !heading.getClientRects().length || seen.has(a.href)) continue;
        const title = heading.innerText.trim().replace(/\s+/g, ' ').slice(0, 160);
        if (!title || a.href.length > 600) continue;
        seen.add(a.href);
        links.push({ title, url: a.href });
        if (links.length === 6) break;
      }
      return { links, url: location.href };
    }),
    'page/native_target': async (params) => {
      if (params.expectOrigin && params.expectOrigin !== location.origin) throw new Error('The page changed');
      if (params.method === 'page/press_key') {
        if (params.ref || params.selector || params.text) {
          const el = findTarget(params);
          if (!el) throw new Error('Key target not found');
          el.focus();
          if (activeElement() !== el) throw new Error('Cannot focus key target');
        }
        const spec = parseKeySpec(params.key, params.modifiers);
        return { ...input.keyInit(spec.key, spec), url: location.href };
      }
      const typing = params.method === 'page/type';
      const { el, point, coveredBy } = await approach(typing ? { ...params, text: undefined } : params);
      refuseDisabled(el);
      refuseOccluded(coveredBy);
      if (typing) {
        if (!(input.isTextField(el) || el.isContentEditable) || el.readOnly) throw new Error('Not an editable field');
        el.focus();
        if (activeElement() !== el) throw new Error('Cannot focus field');
        input.selectAll(el);
      }
      return { point, url: location.href };
    },
    'page/inspect': (params) =>
      reply(() => {
        const el = findTarget(params);
        if (!el) throw new Error('Element not found');
        highlight(el);
        return { ...describe(el), ref: refOf(el), stableRef: true };
      }),
    'page/click': async (params) => {
      const { el, point, target, coveredBy } = await approach(params);
      refuseDisabled(el);
      refuseOccluded(coveredBy);
      cursor.press();
      const clicked = describe(el);
      input.click(target, point);
      return { clicked, ...where() };
    },
    'page/type': async (params) => {
      const field = { ref: params.ref, selector: params.selector, expectLabel: params.expectLabel };
      const { el, point, target, coveredBy } = await approach(field, 'Field');
      if (!(input.isTextField(el) || el.isContentEditable)) {
        throw makeCodedError('NOT_INTERACTIVE', 'Target is not a text field');
      }
      refuseDisabled(el);
      refuseOccluded(coveredBy);
      if (el.readOnly) throw makeCodedError('NOT_INTERACTIVE', `"${labelOf(el)}" is read-only, so nothing was typed.`);
      cursor.press();
      input.click(target, point);
      if (!el.isConnected) {
        throw makeCodedError('ELEMENT_STALE', 'The field was replaced when it got focus. Take a new connector_snapshot.', { retryable: true });
      }
      const nextText = params.clear === false && input.isTextField(el)
        ? `${el.value || ''}${String(params.text ?? '')}`
        : String(params.text ?? '');
      await input.typeText(el, nextText);
      if (!el.isConnected) {
        throw makeCodedError('ELEMENT_STALE', 'The page replaced the field while the text was typed, so part of it may be lost. Take a new connector_snapshot and check the field.', { retryable: false });
      }
      const typed = describe(el);
      if (params.submit && pressEnter(el)) el.closest('form')?.requestSubmit();
      return { typed, ...where() };
    },
    'page/search_site': async (params) => {
      const query = String(params.query ?? '').trim();
      if (!query) throw new Error('query is required');
      const el = await typeQuery(query);
      const via = submitSearch(el);
      return { searched: query, field: describe(el), via, ...where() };
    },
    'page/select': async (params) => {
      const { el } = await approach(params);
      if (!(el instanceof HTMLSelectElement)) throw new Error('Target is not a <select>');
      refuseDisabled(el);
      cursor.press();
      const option = input.chooseOption(el, params.value);
      return { selected: el.value, selectedText: option.textContent.trim().slice(0, 120), ...where() };
    },
    'page/scroll': (params) =>
      reply(() => {
        const dy = Number(params.deltaY ?? 600);
        const dx = Number(params.deltaX ?? 0);
        const scroller = input.pickScroller(dx, dy);
        const before = { top: scroller.scrollTop, left: scroller.scrollLeft };
        scroller.scrollBy({ top: dy, left: dx, behavior: 'instant' });
        const moved = scroller.scrollTop !== before.top || scroller.scrollLeft !== before.left;
        return { scrollY: Math.round(scroller.scrollTop), scrollX: Math.round(scroller.scrollLeft), moved, ...where() };
      }),
    'page/highlight': (params) =>
      reply(() => {
        const el = findTarget(params);
        if (el) highlight(el);
        return { ok: Boolean(el) };
      }),
    'page/hover': async (params) => {
      const { el } = await approach(params);
      return { hovered: describe(el), rect: rectOf(el), ...where() };
    },
    'page/double_click': async (params) => {
      const { el, point, target, coveredBy } = await approach(params);
      refuseDisabled(el);
      refuseOccluded(coveredBy);
      cursor.press();
      const doubleClicked = describe(el);
      input.doubleClick(target, point);
      return { doubleClicked, ...where() };
    },
    'page/right_click': async (params) => {
      const { el, point, target } = await approach(params);
      cursor.press();
      const element = describe(el);
      const rect = rectOf(el);
      input.rightClick(target, point);
      return { contextMenu: true, element, rect, ...where() };
    },
    'page/drag': async (params) => {
      const hasCoords = Number.isFinite(Number(params.toX)) && Number.isFinite(Number(params.toY));
      const hasTarget = Boolean(params.toRef || params.toSelector || params.toText);
      const findDrop = () => (hasTarget ? findElement({ ref: params.toRef, selector: params.toSelector, text: params.toText }) : null);
      if (!findTarget(params)) throw new Error('Drag source not found');
      if (hasTarget ? !findDrop() : !hasCoords) throw new Error('Drag target not found');
      const { el: source, point: from } = await approach(params, 'Drag source');
      const drop = findDrop();
      const to = drop ? input.centerOf(drop) : { x: Number(params.toX), y: Number(params.toY) };
      const dragged = { from: describe(source), to: drop ? describe(drop) : null, fromPoint: from, toPoint: to };
      await input.drag(source, from, to, () => drop || input.elementAt(to) || document.body);
      return { dragged, ...where() };
    },
    'page/press_key': (params) => reply(() => pressKey(params)),
    'page/scroll_to': (params) =>
      reply(() => {
        const el = findTarget(params);
        if (!el) throw new Error('Element not found');
        const block = ['start', 'center', 'end', 'nearest'].includes(params.block) ? params.block : 'center';
        el.scrollIntoView({ block, inline: 'nearest', behavior: 'instant' });
        highlight(el);
        return { scrolledTo: describe(el), rect: rectOf(el), scrollY: window.scrollY, scrollX: window.scrollX, url: location.href, title: document.title };
      }),
    'page/wait_for': (params) => waitForCondition(params),
    'page/settle': (params) => waitForQuiet(params),
    'page/extract': (params) => reply(() => extractData(params)),
    'page/console': (params) => reply(() => readConsole(params)),
    'page/network': (params) => reply(() => readNetwork(params)),
    'page/mask_secrets': (params) =>
      reply(() => {
        const mask = params.mask !== false;
        const fields = queryAll('input[type="password"], input[autocomplete*="password" i], input[autocomplete*="cc-" i], input[autocomplete*="one-time" i], input[name*="otp" i], input[name*="cvv" i], input[name*="cvc" i], input[name*="secret" i], input[name*="token" i]');
        let count = 0;
        for (const el of fields) {
          if (!(el instanceof HTMLElement)) continue;
          if (mask) {
            if (el.dataset.skeinPrevFilter === undefined) {
              el.dataset.skeinPrevFilter = el.style.filter || '';
              el.dataset.skeinPrevSecurity = el.style.webkitTextSecurity || '';
            }
            el.style.filter = 'blur(8px)';
            el.style.webkitTextSecurity = 'disc';
            count += 1;
          } else if (el.dataset.skeinPrevFilter !== undefined) {
            el.style.filter = el.dataset.skeinPrevFilter;
            el.style.webkitTextSecurity = el.dataset.skeinPrevSecurity || '';
            delete el.dataset.skeinPrevFilter;
            delete el.dataset.skeinPrevSecurity;
            count += 1;
          }
        }
        return { masked: mask, count };
      }),
    'page/probe_ready': () =>
      reply(() => {
        const bodyText = (document.body?.innerText ?? '').slice(0, 4000);
        const pwVisible = queryAll('input[type="password"]').some(visible);
        const hasLoginText = /\b(sign in|log in|login|войти|вход)\b/i.test(`${document.title} ${bodyText}`);
        const hasTwoFactor = /\b(2fa|two-factor|one-time code|verification code|код подтверждения|двухфактор)\b/i.test(bodyText);
        const hasCaptcha =
          /\/sorry\//i.test(location.href) ||
          queryAll('iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i], iframe[src*="turnstile" i], .g-recaptcha, .h-captcha, .cf-turnstile').length > 0 ||
          /\b(verify you are human|captcha|checking your browser|подтвердите, что вы не робот)\b/i.test(bodyText);
        const meaningfulNodes = queryAll('h1, h2, h3, p, button, a[href], input, select, textarea, [role="button"], [role="main"]').filter(visible).length;
        return {
          url: location.href,
          title: document.title,
          readyState: document.readyState,
          meaningfulNodes,
          lastMutationAt,
          hasPasswordField: pwVisible,
          hasLoginText,
          hasTwoFactor,
          hasCaptcha,
        };
      }),
    'page/element_rect': (params) =>
      reply(() => {
        const el = findTarget(params);
        if (!el) throw makeCodedError('ELEMENT_NOT_FOUND', 'Element not found');
        const r = el.getBoundingClientRect();
        return {
          bbox: { x: r.left, y: r.top, left: r.left, top: r.top, width: r.width, height: r.height },
          scrollX: window.scrollX || 0,
          scrollY: window.scrollY || 0,
          dpr: window.devicePixelRatio || 1,
          zoom: window.outerWidth && window.innerWidth ? window.outerWidth / window.innerWidth : 1,
          viewportWidth: window.innerWidth || 1,
          viewportHeight: window.innerHeight || 1,
          url: location.href,
        };
      }),
  };

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string' || !HANDLERS[msg.type]) return false;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') {
      sendResponse({ ok: false, error: 'This page type is not supported' });
      return false;
    }
    cursor.configure(msg.cursor);
    Promise.resolve(HANDLERS[msg.type](msg.params || {}))
      .then((result) => sendResponse({ ok: true, ...result, cursorAt: cursor.position() }))
      .catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        const payload = { ok: false, error: message, text: message };
        if (err && typeof err === 'object') {
          if (err.code) payload.code = err.code;
          if (err.hint) payload.hint = err.hint;
          if (typeof err.retryable === 'boolean') payload.retryable = err.retryable;
          if (err.obstacle) payload.obstacle = err.obstacle;
        }
        sendResponse(payload);
      });
    return true;
  });
})();
