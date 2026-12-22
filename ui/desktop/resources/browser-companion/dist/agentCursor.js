// The agent's own mouse pointer, drawn over the page. It never moves the pointer of the user:
// actions are dispatched to the page at the point where this one stands.
(() => {
  if (globalThis.__skeinCursor) return;

  const OWN_MARK = 'data-skein-highlight';
  const ACCENT = '#e6ce6a';
  const INK = '#17150f';
  const EASE = 'cubic-bezier(.32,.02,.12,1)';
  const IDLE_HIDE_MS = 6000;
  const RING_MS = 900;
  const SVG = 'http://www.w3.org/2000/svg';

  let enabled = true;
  let parts = null;
  let point = null;
  let hideTimer = 0;
  let ringTimer = 0;

  const isStill = () => document.hidden || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  const place = ({ x, y }) => `translate3d(${x}px, ${y}px, 0)`;
  const inView = ({ x, y }) => ({
    x: Math.min(Math.max(x, 0), Math.max(0, window.innerWidth - 4)),
    y: Math.min(Math.max(y, 0), Math.max(0, window.innerHeight - 4)),
  });

  function styled(tag, style, parent) {
    const el = document.createElement(tag);
    Object.assign(el.style, style);
    parent?.appendChild(el);
    return el;
  }

  function arrow(parent) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '26');
    svg.setAttribute('height', '26');
    Object.assign(svg.style, { display: 'block', transformOrigin: '3px 2px', filter: 'drop-shadow(0 2px 4px rgba(0,0,0,.45))' });
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', 'M3 2.2 L20.2 12.1 L12.3 13.7 L8.4 20.9 Z');
    path.setAttribute('fill', ACCENT);
    path.setAttribute('stroke', INK);
    path.setAttribute('stroke-width', '1.6');
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
    parent.appendChild(svg);
    return svg;
  }

  function build() {
    const host = document.createElement('div');
    host.setAttribute(OWN_MARK, '1');
    host.setAttribute('aria-hidden', 'true');
    host.setAttribute('popover', 'manual');
    Object.assign(host.style, {
      position: 'fixed', inset: '0', width: 'auto', height: 'auto', margin: '0', padding: '0', border: '0',
      background: 'transparent', overflow: 'visible', pointerEvents: 'none', zIndex: '2147483647', display: 'block',
    });
    const root = host.attachShadow({ mode: 'closed' });
    const layer = { position: 'fixed', left: '0', top: '0', pointerEvents: 'none' };
    const ring = styled('div', {
      ...layer, boxSizing: 'border-box', border: `2px solid ${ACCENT}`, borderRadius: '6px',
      boxShadow: '0 0 0 3px rgba(230,206,106,.25)', opacity: '0', transition: 'opacity .25s',
    }, root);
    const pointer = styled('div', { ...layer, opacity: '0', transition: 'opacity .2s', willChange: 'transform' }, root);
    const ripple = styled('div', {
      position: 'absolute', left: '-15px', top: '-16px', width: '36px', height: '36px', borderRadius: '50%',
      boxSizing: 'border-box', border: `2px solid ${ACCENT}`, opacity: '0',
    }, pointer);
    const svg = arrow(pointer);
    const tag = styled('div', {
      position: 'absolute', left: '18px', top: '20px', padding: '2px 7px', borderRadius: '7px', background: ACCENT, color: INK,
      font: '600 11px/1.35 system-ui, sans-serif', whiteSpace: 'nowrap', boxShadow: '0 2px 6px rgba(0,0,0,.3)',
    }, pointer);
    tag.textContent = 'Skein';
    parts = { host, ring, pointer, ripple, svg, tag };
  }

  /** The top layer keeps the pointer above modal dialogs, which no z-index can cover. */
  function show() {
    if (!parts) build();
    const { host, pointer } = parts;
    if (!host.isConnected) document.documentElement.appendChild(host);
    try {
      if (host.matches(':popover-open')) host.hidePopover();
      host.showPopover();
    } catch {
      // a browser without popover still shows the fixed layer
    }
    if (point) pointer.style.opacity = '1';
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, IDLE_HIDE_MS);
  }

  function hide() {
    clearTimeout(hideTimer);
    clearTimeout(ringTimer);
    parts?.host.remove();
  }

  /** Moves the pointer and resolves when it has arrived; at once when nobody can see it. */
  async function moveTo(target) {
    const to = inView(target);
    if (!enabled) {
      point = to;
      return;
    }
    const from = point ?? inView({ x: window.innerWidth * 0.5, y: window.innerHeight * 0.6 });
    point = to;
    show();
    parts.pointer.style.transform = place(to);
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    if (isStill() || distance < 2) return;
    const duration = Math.min(Math.max(90 + distance * 0.35, 120), 380);
    parts.pointer.animate([{ transform: place(from) }, { transform: place(to) }], { duration, easing: EASE });
    await new Promise((resolve) => setTimeout(resolve, duration));
  }

  function press() {
    if (!enabled || !parts || isStill()) return;
    parts.svg.animate([{ transform: 'scale(1)' }, { transform: 'scale(.8)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' });
    parts.ripple.animate([{ transform: 'scale(.3)', opacity: 0.9 }, { transform: 'scale(1.35)', opacity: 0 }], { duration: 420, easing: 'ease-out' });
  }

  function ring(rect) {
    if (!enabled) return;
    show();
    Object.assign(parts.ring.style, {
      width: `${Math.max(4, rect.width + 6)}px`,
      height: `${Math.max(4, rect.height + 6)}px`,
      transform: place({ x: rect.left - 3, y: rect.top - 3 }),
      opacity: '1',
    });
    clearTimeout(ringTimer);
    ringTimer = setTimeout(() => {
      parts.ring.style.opacity = '0';
    }, RING_MS);
  }

  /** `at` carries the place of the pointer over from the previous page of the tab. */
  function configure({ enabled: wanted, at } = {}) {
    enabled = wanted !== false;
    if (!enabled) hide();
    if (!point && at && Number.isFinite(at.x) && Number.isFinite(at.y)) point = inView(at);
  }

  const isOwn = (node) => node instanceof Element && node.hasAttribute(OWN_MARK);

  globalThis.__skeinCursor = { configure, moveTo, press, ring, hide, isOwn, position: () => point, isAnimated: () => enabled && !isStill() };
})();
