// S23.1: read-only page observer (MAIN world, document_start).
// Captures console messages/errors and fetch/XHR/resource network metadata without the debugger permission.
// No request/response bodies or headers are read; every hook preserves the original page behaviour.
(() => {
  try {
    if (window.__skeinPageObserver) return;
    Object.defineProperty(window, '__skeinPageObserver', { value: true, enumerable: false, configurable: false });
  } catch {
    return;
  }

  const targetOrigin = location.origin && location.origin !== 'null' ? location.origin : '*';
  const post = (kind, entry) => {
    try {
      window.postMessage({ __skeinObserver: 1, kind, entry }, targetOrigin);
    } catch {
      // page is going away
    }
  };

  const clip = (text, max) => (String(text ?? '').length > max ? `${String(text).slice(0, max)}…` : String(text ?? ''));

  function formatArg(value, depth = 0) {
    try {
      if (typeof value === 'string') return clip(value, 1000);
      if (value === null) return 'null';
      if (value === undefined) return 'undefined';
      if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
      if (typeof value === 'function') return `[Function ${value.name || 'anonymous'}]`;
      if (value instanceof Error) return clip(`${value.name}: ${value.message}`, 1000);
      if (typeof Element !== 'undefined' && value instanceof Element) {
        const id = value.id ? `#${value.id}` : '';
        const cls = typeof value.className === 'string' && value.className.trim() ? `.${value.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
        return `<${value.tagName.toLowerCase()}${id}${cls}>`;
      }
      if (depth >= 2) return Array.isArray(value) ? '[Array]' : '[Object]';
      if (Array.isArray(value)) {
        const items = value.slice(0, 8).map((item) => formatArg(item, depth + 1));
        return clip(`[${items.join(', ')}${value.length > 8 ? ', …' : ''}]`, 800);
      }
      const keys = Object.keys(value).slice(0, 10);
      return clip(`{${keys.map((k) => `${k}: ${formatArg(value[k], depth + 1)}`).join(', ')}${Object.keys(value).length > 10 ? ', …' : ''}}`, 800);
    } catch {
      return '[unprintable]';
    }
  }

  function recordConsole(level, args) {
    try {
      let text = '';
      if (args.length === 1 && typeof args[0] === 'string') text = clip(args[0], 1500);
      else text = clip(args.map((a) => formatArg(a)).join(' '), 1500);
      post('console', { level, text, at: Date.now() });
    } catch {
      // never break the page
    }
  }

  for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    try {
      const original = console[level];
      if (typeof original !== 'function') continue;
      console[level] = function skeinConsoleWrapper(...args) {
        recordConsole(level === 'debug' ? 'log' : level, args);
        return Reflect.apply(original, console, args);
      };
    } catch {
      // ignore read-only console
    }
  }

  try {
    window.addEventListener('error', (event) => {
      const target = event.target;
      if (target && target !== window && target.tagName) {
        recordConsole('error', [`Failed to load ${String(target.tagName).toLowerCase()}: ${target.src || target.href || ''}`]);
        return;
      }
      recordConsole('error', [`Uncaught ${event.message || 'error'}${event.filename ? ` (${event.filename}:${event.lineno || 0}:${event.colno || 0})` : ''}`]);
    }, true);
    window.addEventListener('unhandledrejection', (event) => {
      recordConsole('error', ['Unhandled rejection:', formatArg(event.reason)]);
    });
  } catch {
    // ignore
  }

  function urlOf(input) {
    try {
      if (typeof input === 'string') return new URL(input, location.href).toString();
      if (input && typeof input.url === 'string') return new URL(input.url, location.href).toString();
    } catch {
      // ignore
    }
    return clip(String(input ?? ''), 500);
  }

  function methodOf(input, fallback) {
    try {
      if (input && typeof input === 'object' && input.method) return String(input.method).toUpperCase();
      if (typeof input === 'string') return fallback;
    } catch {
      // ignore
    }
    return fallback;
  }

  try {
    const originalFetch = window.fetch;
    if (typeof originalFetch === 'function') {
      window.fetch = function skeinFetchWrapper(input, init) {
        const started = performance.now();
        const url = urlOf(input);
        const method = methodOf(init, methodOf(input, 'GET'));
        let promise;
        try {
          promise = Reflect.apply(originalFetch, this, arguments);
        } catch (err) {
          post('network', { url, method, status: 0, type: 'fetch', ok: false, durationMs: Math.round(performance.now() - started), error: String(err && err.message ? err.message : err), at: Date.now() });
          throw err;
        }
        return promise.then(
          (response) => {
            post('network', {
              url,
              method,
              status: response ? response.status : 0,
              type: 'fetch',
              ok: Boolean(response && response.ok),
              durationMs: Math.round(performance.now() - started),
              at: Date.now(),
            });
            return response;
          },
          (err) => {
            post('network', { url, method, status: 0, type: 'fetch', ok: false, durationMs: Math.round(performance.now() - started), error: String(err && err.message ? err.message : err), at: Date.now() });
            throw err;
          },
        );
      };
    }
  } catch {
    // ignore
  }

  try {
    if (typeof XMLHttpRequest !== 'undefined') {
      const originalOpen = XMLHttpRequest.prototype.open;
      const originalSend = XMLHttpRequest.prototype.send;
      const meta = new WeakMap();
      XMLHttpRequest.prototype.open = function skeinXhrOpen(method, url) {
        try {
          meta.set(this, { method: String(method || 'GET').toUpperCase(), url: urlOf(url) });
        } catch {
          // ignore
        }
        return Reflect.apply(originalOpen, this, arguments);
      };
      XMLHttpRequest.prototype.send = function skeinXhrSend() {
        try {
          const info = meta.get(this) || { method: 'GET', url: '' };
          const started = performance.now();
          this.addEventListener('loadend', () => {
            try {
              post('network', {
                url: info.url,
                method: info.method,
                status: this.status || 0,
                type: 'xhr',
                ok: this.status >= 200 && this.status < 400,
                durationMs: Math.round(performance.now() - started),
                at: Date.now(),
              });
            } catch {
              // ignore
            }
          });
        } catch {
          // ignore
        }
        return Reflect.apply(originalSend, this, arguments);
      };
    }
  } catch {
    // ignore
  }

  try {
    if (typeof PerformanceObserver !== 'undefined') {
      const seen = new Set();
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          try {
            if (!entry || entry.entryType !== 'resource') continue;
            const url = String(entry.name || '');
            if (!/^https?:/i.test(url) || seen.has(url + entry.startTime)) continue;
            seen.add(url + entry.startTime);
            if (seen.size > 300) seen.clear();
            post('network', {
              url,
              method: 'GET',
              status: null,
              type: String(entry.initiatorType || 'resource'),
              ok: true,
              durationMs: Math.round(Number(entry.duration) || 0),
              at: Date.now(),
            });
          } catch {
            // ignore
          }
        }
      });
      observer.observe({ type: 'resource', buffered: true });
    }
  } catch {
    // ignore
  }
})();
