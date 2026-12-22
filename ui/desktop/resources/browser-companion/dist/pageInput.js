// Mouse, keyboard and text input of the agent, dispatched to the page the way a browser does it.
(() => {
  if (globalThis.__skeinInput) return;
  const cursor = globalThis.__skeinCursor;

  const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex], [contenteditable=""], [contenteditable="true"]';
  const WHOLE_VALUE_TYPES = new Set(['date', 'datetime-local', 'month', 'week', 'time', 'color', 'range', 'number']);
  const TYPING_BUDGET_MS = 450;
  const MAX_TYPING_STEPS = 40;
  const KEY_CODES = {
    Enter: 13, Escape: 27, Tab: 9, ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
    Backspace: 8, Delete: 46, Home: 36, End: 35, PageUp: 33, PageDown: 34,
  };

  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const isTextField = (el) => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
  const isDisabled = (el) => el.matches?.(':disabled') === true || el.getAttribute?.('aria-disabled') === 'true';

  function centerOf(el) {
    const rect = el.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  function elementAt({ x, y }) {
    let el = document.elementFromPoint(x, y);
    while (el?.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  function contains(outer, inner) {
    for (let node = inner; node; node = node.parentNode || node.host) if (node === outer) return true;
    return false;
  }

  /**
   * Where the pointer lands inside `el`, and what really receives the event there. A control nested
   * in `el` never receives it: the user agreed to `el`.
   */
  function hitTarget(el, interactive) {
    const rect = el.getBoundingClientRect();
    const at = (fx, fy) => ({ x: rect.left + rect.width * fx, y: rect.top + rect.height * fy });
    let coveredBy = null;
    for (const point of [at(0.5, 0.5), at(0.25, 0.5), at(0.75, 0.5), at(0.5, 0.25), at(0.5, 0.75)]) {
      const hit = elementAt(point);
      if (!hit) continue;
      if (contains(el, hit)) {
        const control = hit === el ? el : hit.closest(interactive);
        const nested = control && control !== el && contains(el, control);
        if (!nested) return { point, target: hit, coveredBy: null };
      } else {
        coveredBy ??= hit;
      }
    }
    const isOwnLabel = coveredBy && [...(el.labels || [])].some((label) => contains(label, coveredBy));
    return { point: centerOf(el), target: el, coveredBy: isOwnLabel || (coveredBy && contains(coveredBy, el)) ? null : coveredBy };
  }

  function fire(el, type, { x, y }, { button = 0, buttons = 0, detail = 0, relatedTarget = null } = {}) {
    const isPointer = type.startsWith('pointer');
    const crosses = type.endsWith('enter') || type.endsWith('leave');
    const init = {
      bubbles: !crosses, cancelable: !crosses, composed: true, view: window, detail,
      button: isPointer && /move|over|enter|out|leave/.test(type) ? -1 : button,
      buttons, clientX: x, clientY: y, screenX: window.screenX + x, screenY: window.screenY + y, relatedTarget,
    };
    if (!isPointer) return el.dispatchEvent(new MouseEvent(type, init));
    return el.dispatchEvent(new PointerEvent(type, { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true, pressure: buttons ? 0.5 : 0 }));
  }

  let hovered = null;

  function hoverAt(target, point) {
    if (hovered !== target) {
      if (hovered?.isConnected) {
        for (const type of ['pointerout', 'pointerleave', 'mouseout', 'mouseleave']) fire(hovered, type, point, { relatedTarget: target });
      }
      for (const type of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter']) fire(target, type, point, { relatedTarget: hovered });
      hovered = target;
    }
    fire(target, 'pointermove', point);
    fire(target, 'mousemove', point);
  }

  function focusFrom(target) {
    const focusable = target.closest?.(FOCUSABLE);
    if (focusable) focusable.focus({ preventScroll: true });
    else document.activeElement?.blur?.();
  }

  function pressButton(target, point, { button = 0, detail = 1 } = {}) {
    const buttons = button === 2 ? 2 : 1;
    fire(target, 'pointerdown', point, { button, buttons });
    if (fire(target, 'mousedown', point, { button, buttons, detail })) focusFrom(target);
  }

  function releaseButton(target, point, { button = 0, detail = 1 } = {}) {
    fire(target, 'pointerup', point, { button });
    fire(target, 'mouseup', point, { button, detail });
  }

  /** A page may redraw the control on mousedown; the click then belongs to what replaced it. */
  const survivor = (target, point) => (target.isConnected ? target : elementAt(point));

  function click(target, point, detail = 1) {
    pressButton(target, point, { detail });
    const live = survivor(target, point);
    if (!live) return;
    releaseButton(live, point, { detail });
    survivor(live, point)?.dispatchEvent(
      new PointerEvent('click', {
        bubbles: true, cancelable: true, composed: true, view: window, detail, button: 0, clientX: point.x, clientY: point.y,
        pointerId: 1, pointerType: 'mouse', isPrimary: true,
      }),
    );
  }

  function doubleClick(target, point) {
    click(target, point, 1);
    click(target, point, 2);
    if (target.isConnected) fire(target, 'dblclick', point, { detail: 2 });
  }

  function rightClick(target, point) {
    pressButton(target, point, { button: 2 });
    releaseButton(target, point, { button: 2 });
    fire(target, 'contextmenu', point, { button: 2 });
  }

  function dragEvent(el, type, point, dataTransfer) {
    return el.dispatchEvent(
      new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer, clientX: point.x, clientY: point.y }),
    );
  }

  const DRAG_STEPS = 8;

  /** Pages built on pointer events follow the moves; pages built on HTML drag-and-drop get its events. */
  async function drag(source, from, to, resolveTarget) {
    const isNative = source.closest('[draggable="true"]') !== null || source.matches('a[href], img');
    pressButton(source, from);
    const data = new DataTransfer();
    data.setData('text/plain', (source.innerText || source.getAttribute('aria-label') || source.id || 'item').trim().slice(0, 120));
    const isDragging = isNative && dragEvent(source, 'dragstart', from, data);
    const travel = cursor.moveTo(to);
    let over = source;
    for (let step = 1; step <= DRAG_STEPS; step += 1) {
      const point = { x: from.x + ((to.x - from.x) * step) / DRAG_STEPS, y: from.y + ((to.y - from.y) * step) / DRAG_STEPS };
      const next = step === DRAG_STEPS ? resolveTarget() : elementAt(point) || over;
      if (isDragging) {
        if (next !== over) {
          dragEvent(next, 'dragenter', point, data);
          dragEvent(over, 'dragleave', point, data);
        }
        dragEvent(next, 'dragover', point, data);
      } else {
        fire(next, 'pointermove', point, { buttons: 1 });
        fire(next, 'mousemove', point, { buttons: 1 });
      }
      over = next;
      if (cursor.isAnimated()) await pause(16);
    }
    await travel;
    if (isDragging) {
      dragEvent(over, 'drop', to, data);
      if (source.isConnected) dragEvent(source, 'dragend', to, data);
    } else {
      releaseButton(over, to);
    }
    return over;
  }

  function writeNative(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
  }

  function inputEvent(type, inputType, data) {
    return new InputEvent(type, { bubbles: true, cancelable: type === 'beforeinput', composed: true, inputType, data });
  }

  function setValue(el, value, inputType = 'insertText', data = value) {
    if (!el.dispatchEvent(inputEvent('beforeinput', inputType, data))) return false;
    writeNative(el, value);
    el.dispatchEvent(inputEvent('input', inputType, data));
    return true;
  }

  function keyInit(key, mods = {}) {
    const isChar = key.length === 1;
    const keyCode = KEY_CODES[key] ?? (isChar ? key.toUpperCase().charCodeAt(0) : 0);
    const code = isChar
      ? /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : /[0-9]/.test(key) ? `Digit${key}` : key === ' ' ? 'Space' : ''
      : key;
    return { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true, composed: true, ...mods };
  }

  const keyDown = (el, init) => el.dispatchEvent(new KeyboardEvent('keydown', init));
  const keyUp = (el, init) => el.dispatchEvent(new KeyboardEvent('keyup', init));
  function keyPress(el, init) {
    const charCode = init.key === 'Enter' ? 13 : init.key.codePointAt(0);
    return el.dispatchEvent(new KeyboardEvent('keypress', { ...init, charCode, keyCode: charCode, which: charCode }));
  }

  function chunksOf(text) {
    const chars = Array.from(text);
    const size = Math.max(1, Math.ceil(chars.length / MAX_TYPING_STEPS));
    return Array.from({ length: Math.ceil(chars.length / size) }, (_, i) => chars.slice(i * size, (i + 1) * size).join(''));
  }

  async function typeIntoField(el, text) {
    el.select?.();
    if (WHOLE_VALUE_TYPES.has(el.type) || !text) {
      setValue(el, text, text ? 'insertText' : 'deleteContentBackward', text || null);
    } else {
      const chunks = chunksOf(text);
      const delay = cursor.isAnimated() ? Math.min(18, TYPING_BUDGET_MS / chunks.length) : 0;
      let typed = '';
      for (const chunk of chunks) {
        const init = chunk.length <= 2 ? keyInit(chunk) : null;
        typed += chunk;
        if (init && !keyDown(el, init)) continue;
        if (init) keyPress(el, init);
        setValue(el, typed, 'insertText', chunk);
        if (init) keyUp(el, init);
        if (delay) await pause(delay);
      }
      // A page that formats while typing may drop characters; the field must end with the asked text.
      if (el.value !== text && !sameLetters(el.value, text)) setValue(el, text);
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const sameLetters = (a, b) => a.replace(/[^\p{L}\p{N}]/gu, '') === b.replace(/[^\p{L}\p{N}]/gu, '');

  function selectAll(el) {
    if (isTextField(el)) {
      el.select();
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  /** Editors keep their own model of the text, so it has to arrive as an edit and not as new nodes. */
  function typeIntoEditor(el, text) {
    selectAll(el);
    const isDone = text ? document.execCommand('insertText', false, text) : document.execCommand('delete');
    if (isDone) return;
    el.textContent = text;
    el.dispatchEvent(inputEvent('input', 'insertText', text));
  }

  async function typeText(el, text) {
    el.focus({ preventScroll: true });
    if (el.isContentEditable) typeIntoEditor(el, text);
    else await typeIntoField(el, text);
  }

  function editField(el, key) {
    const { value } = el;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const isRange = start !== end;
    let next = null;
    if (key === 'Backspace') next = { from: isRange ? start : Math.max(0, start - 1), to: end, text: '', type: 'deleteContentBackward' };
    else if (key === 'Delete') next = { from: start, to: isRange ? end : Math.min(value.length, end + 1), text: '', type: 'deleteContentForward' };
    else if (key === 'Enter') next = { from: start, to: end, text: '\n', type: 'insertLineBreak' };
    else next = { from: start, to: end, text: key, type: 'insertText' };
    if (next.from === next.to && !next.text) return;
    if (!setValue(el, value.slice(0, next.from) + next.text + value.slice(next.to), next.type, next.text || null)) return;
    const caret = next.from + next.text.length;
    if (el.selectionStart !== null) el.setSelectionRange(caret, caret);
  }

  function editContent(key) {
    if (key === 'Backspace') document.execCommand('delete');
    else if (key === 'Delete') document.execCommand('forwardDelete');
    else if (key === 'Enter') document.execCommand('insertParagraph');
    else document.execCommand('insertText', false, key);
  }

  function moveCaret(el, key) {
    if (el.selectionStart === null) return;
    const { length } = el.value;
    const caret = { ArrowLeft: Math.max(0, el.selectionStart - 1), ArrowRight: Math.min(length, el.selectionEnd + 1), Home: 0, End: length }[key];
    if (caret !== undefined) el.setSelectionRange(caret, caret);
  }

  function chooseOption(select, wanted) {
    const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    const needle = norm(wanted);
    const options = [...select.options];
    const option =
      options.find((o) => o.value === String(wanted)) ||
      options.find((o) => norm(o.textContent) === needle) ||
      (needle ? options.find((o) => norm(o.textContent).includes(needle)) : undefined);
    if (!option) {
      const list = options.slice(0, 30).map((o) => `"${o.textContent.trim().slice(0, 60)}" (${o.value.slice(0, 40)})`).join(', ');
      throw new Error(`No such option. Available: ${list || 'none'}`);
    }
    if (option.disabled) throw new Error(`Option "${option.textContent.trim()}" is disabled`);
    select.focus({ preventScroll: true });
    if (select.multiple) option.selected = true;
    else select.selectedIndex = option.index;
    select.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return option;
  }

  function canScroll(el, dx, dy) {
    const isPage = el === document.scrollingElement;
    const style = getComputedStyle(el);
    const allows = (overflow) => (isPage ? overflow !== 'hidden' : /auto|scroll|overlay/.test(overflow));
    const vertical = dy !== 0 && allows(style.overflowY) && (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0);
    const horizontal = dx !== 0 && allows(style.overflowX) && (dx > 0 ? el.scrollLeft + el.clientWidth < el.scrollWidth - 1 : el.scrollLeft > 0);
    return vertical || horizontal;
  }

  function scrollerFor(el, dx, dy) {
    for (let node = el; node; node = node.parentElement || node.getRootNode?.().host) if (canScroll(node, dx, dy)) return node;
    return null;
  }

  /** The page itself, or on an app-like page the pane in the middle of the screen. */
  function pickScroller(dx, dy) {
    const page = document.scrollingElement || document.documentElement;
    if (canScroll(page, dx, dy)) return page;
    const middle = scrollerFor(elementAt({ x: window.innerWidth / 2, y: window.innerHeight / 2 }), dx, dy);
    if (middle) return middle;
    let best = null;
    let bestArea = 0;
    for (const el of document.querySelectorAll('div, main, section, article, aside, ul, ol, nav, table, textarea')) {
      if (el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1) continue;
      const area = el.clientWidth * el.clientHeight;
      if (area > bestArea && canScroll(el, dx, dy)) {
        best = el;
        bestArea = area;
      }
    }
    return best || page;
  }

  globalThis.__skeinInput = {
    isTextField, isDisabled, centerOf, elementAt, hitTarget, hoverAt, click, doubleClick, rightClick, drag, typeText, keyInit, keyDown, keyPress, keyUp,
    editField, editContent, moveCaret, selectAll, chooseOption, scrollerFor, pickScroller,
  };
})();
