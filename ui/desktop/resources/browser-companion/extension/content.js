// S23: page side of the Skein Browser Connector. Runs in an isolated world on http(s) pages.
(() => {
  if (window.__skeinConnectorLoaded) return;
  window.__skeinConnectorLoaded = true;

  const refs = new Map();
  let refSeq = 0;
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
    refs.clear();
    refSeq = 0;
    const nodes = [...document.querySelectorAll(INTERACTIVE)].filter(visible).slice(0, 250);
    for (const el of nodes) {
      refSeq += 1;
      const ref = `e${refSeq}`;
      refs.set(ref, el);
      el.setAttribute('data-skein-ref', ref);
    }
    return nodes;
  }

  function findElement({ ref, selector, text }) {
    if (ref) {
      const clean = String(ref).replace(/^@/, '');
      const fromMap = refs.get(clean);
      if (fromMap && fromMap.isConnected) return fromMap;
      const byAttr = document.querySelector(`[data-skein-ref="${CSS.escape(clean)}"]`);
      if (byAttr) return byAttr;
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

  function snapshot() {
    const nodes = assignRefs();
    const lines = [];
    for (const el of nodes.slice(0, 120)) {
      const ref = el.getAttribute('data-skein-ref');
      const info = describe(el);
      if (!info) continue;
      let line = `[${ref}] ${info.role} "${info.label}"`;
      if (info.href) line += ` -> ${info.href}`;
      if (info.passwordField) line += ' (password field, value hidden)';
      if (info.formSubmit) line += ' (submit-like)';
      lines.push(line);
    }
    return { refs: lines.join('\n'), count: nodes.length };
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
        border: '2px solid #7aa2ff',
        borderRadius: '4px',
        boxShadow: '0 0 0 3px rgba(122,162,255,.25)',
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

  function reply(fn) {
    try {
      const result = fn();
      return Promise.resolve(result);
    } catch (err) {
      return Promise.reject(err);
    }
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
    'page/snapshot': () => reply(() => snapshot()),
    'page/inspect': (params) =>
      reply(() => {
        assignRefs();
        const el = findElement(params);
        if (!el) throw new Error('Element not found');
        highlight(el);
        return { ...describe(el), ref: el.getAttribute('data-skein-ref') || '' };
      }),
    'page/click': (params) =>
      reply(() => {
        assignRefs();
        const el = findElement(params);
        if (!el) throw new Error('Element not found');
        highlight(el);
        if (el instanceof HTMLElement) el.click();
        else el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
        return { clicked: describe(el), url: location.href, title: document.title };
      }),
    'page/type': (params) =>
      reply(() => {
        assignRefs();
        const el = findElement(params);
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
    'page/select': (params) =>
      reply(() => {
        assignRefs();
        const el = findElement(params);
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
        assignRefs();
        const el = findElement(params);
        if (el) highlight(el);
        return { ok: Boolean(el) };
      }),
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
