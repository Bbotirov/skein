// Argument parsing, policy helpers and screenshot result formatting for the deep computer-use tools (S22c-G).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MOUSE_BUTTONS = ['left', 'right', 'middle'];
export const MAX_MONITOR_INDEX = 15;
export const MAX_DRAG_STEPS = 60;
export const MAX_SCROLL_DELTA = 120000;
export const COORDINATE_LIMIT = 100000;

function finiteInt(value, name) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`${name} must be a finite number`);
  return Math.round(n);
}

function coordinate(value, name) {
  const n = finiteInt(value, name);
  if (Math.abs(n) > COORDINATE_LIMIT) throw new Error(`${name} is out of range (±${COORDINATE_LIMIT})`);
  return n;
}

export function normalizeButton(button) {
  const b = String(button ?? 'left').trim().toLowerCase();
  if (!MOUSE_BUTTONS.includes(b)) throw new Error(`button must be one of ${MOUSE_BUTTONS.join(', ')}`);
  return b;
}

export function normalizeClickArgs(args) {
  const a = args && typeof args === 'object' ? args : {};
  return { x: coordinate(a.x, 'x'), y: coordinate(a.y, 'y'), button: normalizeButton(a.button) };
}

export function normalizeDragArgs(args) {
  const a = args && typeof args === 'object' ? args : {};
  const x1 = coordinate(a.x1, 'x1');
  const y1 = coordinate(a.y1, 'y1');
  const x2 = coordinate(a.x2, 'x2');
  const y2 = coordinate(a.y2, 'y2');
  if (x1 === x2 && y1 === y2) throw new Error('drag start and end points must differ');
  const rawSteps = a.steps === undefined || a.steps === null ? 12 : finiteInt(a.steps, 'steps');
  const steps = Math.max(2, Math.min(MAX_DRAG_STEPS, rawSteps));
  return { x1, y1, x2, y2, steps, button: normalizeButton(a.button) };
}

export function normalizeScrollArgs(args) {
  const a = args && typeof args === 'object' ? args : {};
  const delta = finiteInt(a.delta, 'delta');
  if (delta === 0) throw new Error('delta must be a non-zero wheel delta (120 = one notch)');
  if (Math.abs(delta) > MAX_SCROLL_DELTA) throw new Error(`delta is out of range (±${MAX_SCROLL_DELTA})`);
  return { x: coordinate(a.x, 'x'), y: coordinate(a.y, 'y'), delta };
}

export function normalizeMonitorArgs(args) {
  const a = args && typeof args === 'object' ? args : {};
  const all = a.all === true;
  let monitor = null;
  if (a.monitor !== undefined && a.monitor !== null && a.monitor !== '') {
    monitor = finiteInt(a.monitor, 'monitor');
    if (monitor < 0 || monitor > MAX_MONITOR_INDEX) {
      throw new Error(`monitor index must be between 0 and ${MAX_MONITOR_INDEX}`);
    }
  }
  return { monitor, all };
}

export function normalizeWindowTarget(args) {
  const a = args && typeof args === 'object' ? args : {};
  const hasHwnd = a.hwnd !== undefined && a.hwnd !== null && a.hwnd !== '';
  const hwnd = hasHwnd ? finiteInt(a.hwnd, 'hwnd') : null;
  if (hwnd !== null && hwnd <= 0) throw new Error('hwnd must be a positive window handle');
  const title = typeof a.title_contains === 'string' ? a.title_contains.trim() : '';
  if (hwnd === null && !title) throw new Error('Provide hwnd or title_contains');
  return { hwnd, title_contains: title };
}

export function screenshotDirectory(env = process.env) {
  if (env.SKEIN_COMPUTER_USE_DIR && env.SKEIN_COMPUTER_USE_DIR.trim()) {
    return path.resolve(env.SKEIN_COMPUTER_USE_DIR.trim());
  }
  const dataDir = env.SKEIN_CODE_INDEX_DATA_DIR || env.SKEIN_DATA_DIR || env.SKEIN_WORKSPACE || process.cwd();
  return path.join(path.resolve(dataDir), 'computer-use', 'screenshots');
}

function stamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function screenshotFileName(kind, now = new Date(), rand = crypto.randomBytes(3).toString('hex')) {
  const prefix = kind === 'window_screenshot' ? 'window' : 'screen';
  return `${prefix}-${stamp(now)}-${rand}.png`;
}

export function normalizeToolArgs(tool, args) {
  switch (tool) {
    case 'click_at':
    case 'double_click_at':
      return normalizeClickArgs(args);
    case 'drag':
      return normalizeDragArgs(args);
    case 'scroll_at':
      return normalizeScrollArgs(args);
    case 'screen_screenshot':
      return normalizeMonitorArgs(args);
    case 'window_screenshot':
      return normalizeWindowTarget(args);
    default:
      return args && typeof args === 'object' ? args : {};
  }
}

/** MCP tool result for a saved screenshot: the model gets a resource link (file://) plus JSON metadata. */
export function screenshotResource(meta, filePath) {
  const uri = pathToFileURL(path.resolve(filePath)).href;
  const name = path.basename(filePath);
  const description =
    meta?.kind === 'window_screenshot'
      ? `Screenshot of window ${meta.title ?? meta.hwnd ?? ''} (${meta.width}x${meta.height})`
      : `Screen screenshot ${meta?.label ?? 'primary'} (${meta?.width}x${meta?.height})`;
  return {
    content: [
      { type: 'resource_link', uri, name, mimeType: 'image/png', description, title: name },
      { type: 'text', text: `${description}\n${JSON.stringify({ ...meta, path: filePath })}` },
    ],
  };
}

export function assertScreenshotFile(filePath) {
  const st = fs.existsSync(filePath) ? fs.statSync(filePath) : null;
  if (!st || !st.isFile() || st.size < 8) throw new Error(`Screenshot was not written: ${filePath}`);
  return st.size;
}
