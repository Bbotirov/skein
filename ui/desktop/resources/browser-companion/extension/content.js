// S23: page side of the Skein Browser Connector. Runs in an isolated world on http(s) pages.
(() => {
  if (window.__skeinConnectorLoaded) return;
  window.__skeinConnectorLoaded = true;

  // A ref names one element for the whole life of the document. The random thousand keeps a ref
  // taken on the previous page from matching an element here.
  const refs = new Map();
  const refByElement = new WeakMap();
  let refSeq = (1 + Math.floor(Math.random() * 999)) * 1000;
  const OBS = { console: [], network: [] };
  const OBS_LIMIT = 160;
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
    'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="checkbox"], [role="tab"], [role="menuitem"], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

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

  function assignRefs() {
    for (const [ref, el] of refs) if (!el.isConnected) refs.delete(ref);
    const nodes = [...document.querySelectorAll(INTERACTIVE)].filter(visible).slice(0, 250);
    for (const el of nodes) refOf(el);
    return nodes;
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

  function findElement({ ref, selector, text }) {
    if (ref) {
      const el = elementByRef(ref);
      if (!el) throw new Error(`Element ${cleanRef(ref)} is no longer on this page. Take a new connector_snapshot and use a ref from it.`);
      return el;
    }
    if (selector) {
      try {
        return document.querySelector(selector);
      } catch {
        return null;
      }
    }
    if (text) {
      const needle = String(text).trim().toLowerCase();
      const candidates = [...document.querySelectorAll('a, button, [role="button"], [role="link"], [role="menuitem"]')].filter(visible);
      const exact = candidates.find((el) => (el.innerText || el.textContent || '').trim().toLowerCase() === needle);
      if (exact) return exact;
      const partial = candidates.find((el) => (el.innerText || el.textContent || '').trim().toLowerCase().includes(needle));
      if (partial) return partial;
    }
    return null;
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
    const clone = document.body ? document.body.cloneNode(true) : null;
    if (clone) {
      for (const el of clone.querySelectorAll('script,style,noscript,svg,canvas,iframe')) el.remove();
      return (clone.innerText || clone.textContent || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 50000);
    }
    return '';
  }

  function pageMarkdown() {
    const lines = [];
    const push = (s) => {
      if (s && s.trim()) lines.push(s.trim());
    };
    const walk = (el) => {
      if (lines.join('\n').length > 48000) return;
      if (!(el instanceof HTMLElement)) return;
      const tag = el.tagName.toLowerCase();
      if (['script', 'style', 'noscript', 'svg', 'canvas', 'iframe', 'nav', 'footer'].includes(tag)) return;
      if (/^h[1-6]$/.test(tag)) {
        push(`${'#'.repeat(Number(tag[1]))} ${(el.innerText || '').trim()}`);
        return;
      }
      if (tag === 'p') {
        push((el.innerText || '').trim());
        return;
      }
      if (tag === 'li') {
        push(`- ${(el.innerText || '').trim()}`);
        return;
      }
      if (tag === 'pre' || tag === 'code') {
        push('```\n' + (el.innerText || '').trim() + '\n```');
        return;
      }
      for (const child of el.children) walk(child);
    };
    if (document.querySelector('article, main')) {
      for (const root of document.querySelectorAll('article, main')) walk(root);
    } else if (document.body) {
      walk(document.body);
    }
    return lines.join('\n\n').slice(0, 50000);
  }

  function snapshot(mode = 'compact') {
    const nodes = assignRefs();
    const full = mode === 'full';
    const limit = full ? 250 : 80;
    const lines = [];
    for (const el of nodes.slice(0, limit)) {
      const ref = refOf(el);
      const info = describe(el);
      if (!info) continue;
      let line = `[${ref}] ${info.role} "${info.label}"`;
      if (info.href) line += ` -> ${info.href}`;
      if (info.passwordField) line += ' (password field, value hidden)';
      if (info.formSubmit) line += ' (submit-like)';
      lines.push(line);
    }
    const truncated = nodes.length > limit;
    if (truncated) lines.push(`… ${nodes.length - limit} more interactive element(s); use mode "full" to see all`);
    return { refs: lines.join('\n'), count: nodes.length, mode: full ? 'full' : 'compact', truncated };
  }

  function highlight(el) {
    try {
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const rect = el.getBoundingClientRect();
      const box = document.createElement('div');
      box.setAttribute('data-skein-highlight', '1');
      Object.assign(box.style, {
        position: 'fixed',
        left: `${Math.max(0, rect.left - 3)}px`,
        top: `${Math.max(0, rect.top - 3)}px`,
        width: `${Math.max(4, rect.width + 6)}px`,
        height: `${Math.max(4, rect.height + 6)}px`,
        border: '2px solid #e6ce6a',
        borderRadius: '4px',
        boxShadow: '0 0 0 3px rgba(230,206,106,.25)',
        pointerEvents: 'none',
        zIndex: '2147483647',
        transition: 'opacity .35s',
      });
      document.documentElement.appendChild(box);
      setTimeout(() => {
        box.style.opacity = '0';
        setTimeout(() => box.remove(), 400);
      }, 600);
    } catch {
      // highlighting is cosmetic
    }
  }

  function setNativeValue(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function findSearchField() {
    const nodes = [...document.querySelectorAll('input, textarea, [role="searchbox"], [contenteditable="true"], [contenteditable=""]')];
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

  function submitSearch(el, query) {
    const form = el.closest('form');
    const via = form ? 'form' : 'enter';
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) setNativeValue(el, query);
    else {
      el.textContent = query;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: query }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    el.focus();
    setTimeout(() => {
      try {
        const init = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, charCode: 13, bubbles: true, cancelable: true, composed: true };
        const down = new KeyboardEvent('keydown', init);
        el.dispatchEvent(down);
        el.dispatchEvent(new KeyboardEvent('keypress', init));
        el.dispatchEvent(new KeyboardEvent('keyup', init));
        if (down.defaultPrevented) return;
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

  function mouseEvent(el, type, { button = 0, buttons = 0, detail = 1, x, y } = {}) {
    const pos = x !== undefined && y !== undefined ? { clientX: x, clientY: y } : (() => {
      const r = el.getBoundingClientRect();
      return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    })();
    return new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button, buttons, detail, ...pos });
  }

  function visibleTextMatch(text) {
    const needle = String(text ?? '').trim().toLowerCase();
    if (!needle) return true;
    const body = (document.body?.innerText || document.body?.textContent || '').toLowerCase();
    return body.includes(needle);
  }

  async function waitForCondition(params) {
    const state = params.state === 'hidden' ? 'hidden' : 'visible';
    const timeoutMs = Math.min(Math.max(Number(params.timeoutMs) || 5000, 100), 25000);
    const selector = typeof params.selector === 'string' ? params.selector.trim() : '';
    const ref = typeof params.ref === 'string' ? params.ref.trim() : '';
    const text = typeof params.text === 'string' ? params.text : '';
    if (!selector && !ref && !text.trim()) throw new Error('wait_for needs a selector, ref or text');
    if (selector) {
      try {
        document.querySelector(selector);
      } catch {
        throw new Error('Invalid selector');
      }
    }
    const started = Date.now();
    const check = () => {
      if (selector) {
        const el = document.querySelector(selector);
        const present = Boolean(el && visible(el));
        return state === 'visible' ? present : !present;
      }
      if (ref) {
        const el = elementByRef(ref);
        const present = Boolean(el && visible(el));
        return state === 'visible' ? present : !present;
      }
      const found = visibleTextMatch(text);
      return state === 'visible' ? found : !found;
    };
    while (Date.now() - started <= timeoutMs) {
      if (check()) {
        return { condition: state, target: selector || ref || text.slice(0, 80), waitedMs: Date.now() - started, url: location.href, title: document.title };
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`Timed out after ${timeoutMs} ms waiting for ${state}: ${selector || ref || text.slice(0, 80)}`);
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
      const isOwnMark = (node) => node instanceof Element && node.hasAttribute('data-skein-highlight');
      const isOwnChange = (m) => isOwnMark(m.target) || (m.type === 'childList' && [...m.addedNodes, ...m.removedNodes].every(isOwnMark));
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

  function keyCodeFor(key) {
    if (key.length === 1) {
      if (/[a-z]/i.test(key)) return `Key${key.toUpperCase()}`;
      if (/[0-9]/.test(key)) return `Digit${key}`;
      return key === ' ' ? 'Space' : '';
    }
    return key;
  }

  function moveFocus(shift) {
    const focusable = [...document.querySelectorAll(INTERACTIVE)].filter(visible);
    if (!focusable.length) return null;
    const index = focusable.indexOf(document.activeElement);
    const nextIndex = index < 0 ? (shift ? focusable.length - 1 : 0) : (index + (shift ? -1 : 1) + focusable.length) % focusable.length;
    const next = focusable[nextIndex];
    if (next instanceof HTMLElement) next.focus();
    return next;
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
    const active = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : document.body;
    const init = {
      key: spec.key,
      code: keyCodeFor(spec.key),
      bubbles: true,
      cancelable: true,
      composed: true,
      ctrlKey: spec.ctrlKey,
      altKey: spec.altKey,
      shiftKey: spec.shiftKey,
      metaKey: spec.metaKey,
    };
    const notPrevented = active.dispatchEvent(new KeyboardEvent('keydown', init));
    let defaultAction = '';
    if (notPrevented && spec.key.length === 1 && !spec.ctrlKey && !spec.metaKey && !spec.altKey) {
      active.dispatchEvent(new KeyboardEvent('keypress', { ...init, charCode: spec.key.charCodeAt(0), keyCode: spec.key.charCodeAt(0) }));
    }
    if (notPrevented) {
      const lower = spec.key.toLowerCase();
      if ((spec.ctrlKey || spec.metaKey) && lower === 'a') {
        if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
          active.select();
          defaultAction = 'select-all';
        } else if (active.isContentEditable) {
          const range = document.createRange();
          range.selectNodeContents(active);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
          defaultAction = 'select-all';
        } else if (document.body) {
          const range = document.createRange();
          range.selectNodeContents(document.body);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
          defaultAction = 'select-all';
        }
      } else if (spec.key === 'Tab' && !spec.ctrlKey && !spec.altKey && !spec.metaKey) {
        const focused = moveFocus(spec.shiftKey);
        defaultAction = focused ? `focus:${focused.tagName.toLowerCase()}` : '';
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
      }
    }
    active.dispatchEvent(new KeyboardEvent('keyup', init));
    const nowActive = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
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
    'page/inspect': (params) =>
      reply(() => {
        const el = findTarget(params);
        if (!el) throw new Error('Element not found');
        highlight(el);
        return { ...describe(el), ref: refOf(el), stableRef: true };
      }),
    'page/click': (params) =>
      reply(() => {
        const el = findTarget(params);
        if (!el) throw new Error('Element not found');
        highlight(el);
        if (el instanceof HTMLElement) el.click();
        else el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
        return { clicked: describe(el), url: location.href, title: document.title };
      }),
    'page/type': (params) =>
      reply(() => {
        const el = findTarget({ ref: params.ref, selector: params.selector, expectLabel: params.expectLabel });
        if (!el) throw new Error('Field not found');
        if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el.isContentEditable)) {
          throw new Error('Target is not a text field');
        }
        highlight(el);
        el.focus();
        if (el.isContentEditable) {
          el.textContent = String(params.text ?? '');
          el.dispatchEvent(new InputEvent('input', { bubbles: true, data: String(params.text ?? '') }));
        } else {
          setNativeValue(el, String(params.text ?? ''));
        }
        if (params.submit) {
          const form = el.closest('form');
          if (form) form.requestSubmit();
          else {
            el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
            el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true }));
          }
        }
        return { typed: describe(el), url: location.href, title: document.title };
      }),
    'page/search_site': (params) =>
      reply(() => {
        const query = String(params.query ?? '').trim();
        if (!query) throw new Error('query is required');
        const el = findSearchField();
        if (!el) throw new Error('No search field found on this page');
        highlight(el);
        const via = submitSearch(el, query);
        return { searched: query, field: describe(el), via, url: location.href, title: document.title };
      }),
    'page/select': (params) =>
      reply(() => {
        const el = findTarget(params);
        if (!(el instanceof HTMLSelectElement)) throw new Error('Target is not a <select>');
        highlight(el);
        el.value = String(params.value ?? '');
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { selected: el.value, url: location.href, title: document.title };
      }),
    'page/scroll': (params) =>
      reply(() => {
        const dy = Number(params.deltaY ?? 600);
        const dx = Number(params.deltaX ?? 0);
        window.scrollBy({ top: dy, left: dx, behavior: 'instant' });
        return { scrollY: window.scrollY, scrollX: window.scrollX, url: location.href, title: document.title };
      }),
    'page/highlight': (params) =>
      reply(() => {
        const el = findTarget(params);
        if (el) highlight(el);
        return { ok: Boolean(el) };
      }),
    'page/hover': (params) =>
      reply(() => {
        const el = findTarget(params);
        if (!el) throw new Error('Element not found');
        highlight(el);
        const pos = rectOf(el);
        for (const type of ['mouseover', 'mouseenter', 'mousemove']) {
          el.dispatchEvent(mouseEvent(el, type, { x: pos.x, y: pos.y }));
        }
        return { hovered: describe(el), rect: pos, url: location.href, title: document.title };
      }),
    'page/double_click': (params) =>
      reply(() => {
        const el = findTarget(params);
        if (!el) throw new Error('Element not found');
        highlight(el);
        const pos = rectOf(el);
        for (const detail of [1, 2]) {
          el.dispatchEvent(mouseEvent(el, 'mousedown', { detail, buttons: 1, x: pos.x, y: pos.y }));
          el.dispatchEvent(mouseEvent(el, 'mouseup', { detail, x: pos.x, y: pos.y }));
          el.dispatchEvent(mouseEvent(el, 'click', { detail, x: pos.x, y: pos.y }));
        }
        el.dispatchEvent(mouseEvent(el, 'dblclick', { detail: 2, x: pos.x, y: pos.y }));
        return { doubleClicked: describe(el), url: location.href, title: document.title };
      }),
    'page/right_click': (params) =>
      reply(() => {
        const el = findTarget(params);
        if (!el) throw new Error('Element not found');
        highlight(el);
        const pos = rectOf(el);
        el.dispatchEvent(mouseEvent(el, 'mousedown', { button: 2, buttons: 2, x: pos.x, y: pos.y }));
        el.dispatchEvent(mouseEvent(el, 'mouseup', { button: 2, x: pos.x, y: pos.y }));
        const menuEvent = new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          view: window,
          button: 2,
          buttons: 0,
          clientX: pos.x,
          clientY: pos.y,
        });
        el.dispatchEvent(menuEvent);
        return { contextMenu: true, element: describe(el), rect: pos, url: location.href, title: document.title };
      }),
    'page/drag': (params) =>
      reply(() => {
        const src = findTarget(params);
        if (!src) throw new Error('Drag source not found');
        const hasCoords = Number.isFinite(Number(params.toX)) && Number.isFinite(Number(params.toY));
        const dst = params.toRef || params.toSelector || params.toText ? findElement({ ref: params.toRef, selector: params.toSelector, text: params.toText }) : null;
        if (!dst && !hasCoords) throw new Error('Drag target not found');
        highlight(src);
        const from = rectOf(src);
        const to = dst ? rectOf(dst) : { x: Number(params.toX), y: Number(params.toY) };
        const targetEl = dst || document.elementFromPoint(to.x, to.y) || document.body;
        let dt = null;
        try {
          dt = new DataTransfer();
          dt.setData('text/plain', (src.innerText || src.getAttribute('aria-label') || src.id || 'item').trim().slice(0, 120));
        } catch {
          dt = null;
        }
        src.dispatchEvent(mouseEvent(src, 'mousedown', { buttons: 1, x: from.x, y: from.y }));
        src.dispatchEvent(mouseEvent(src, 'mousemove', { buttons: 1, x: from.x + 4, y: from.y + 4 }));
        try {
          src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: from.x, clientY: from.y }));
          if (targetEl) {
            targetEl.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: to.x, clientY: to.y }));
            targetEl.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: to.x, clientY: to.y }));
            targetEl.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: to.x, clientY: to.y }));
          }
          src.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: to.x, clientY: to.y }));
        } catch {
          // DragEvent/DataTransfer may be unavailable on very old pages; mouse events still fired.
        }
        if (targetEl) {
          targetEl.dispatchEvent(mouseEvent(targetEl, 'mousemove', { buttons: 1, x: to.x, y: to.y }));
          targetEl.dispatchEvent(mouseEvent(targetEl, 'mouseup', { x: to.x, y: to.y }));
        }
        return {
          dragged: { from: describe(src), to: dst ? describe(dst) : null, fromPoint: { x: from.x, y: from.y }, toPoint: { x: to.x, y: to.y } },
          url: location.href,
          title: document.title,
        };
      }),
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
  };

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string' || !HANDLERS[msg.type]) return false;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') {
      sendResponse({ ok: false, error: 'This page type is not supported' });
      return false;
    }
    Promise.resolve(HANDLERS[msg.type](msg.params || {}))
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
    return true;
  });
})();
