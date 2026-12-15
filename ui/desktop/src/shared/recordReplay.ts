// S22c-H Record & Replay: shared types, option/duration validation and event builders (Windows event stream).

export const RECORDING_MIN_DURATION_SECONDS = 1;
export const RECORDING_MAX_DURATION_SECONDS = 3600;
export const RECORDING_DEFAULT_DURATION_SECONDS = 1800;
export const RECORDING_SCREENSHOT_MODES = ['off', 'window_changes', 'interaction_settled'] as const;
export type RecordingScreenshotMode = (typeof RECORDING_SCREENSHOT_MODES)[number];
export type RecordingEndReason = 'stopped' | 'max_duration' | 'cancelled';
export type RecordingToolEndReason = 'stopped' | 'maxDuration' | 'cancelled';
export const RECORDING_DONE_MESSAGE = "I'm done recording.";
export const RECORDING_CANCELLED_MESSAGE = "I've cancelled recording.";
export const RECORDING_MAX_SCREENSHOTS = 120;
export const RECORDING_MAX_EVENTS = 20000;
export const RECORDING_MAX_BODY_BYTES = 262144;

export type RecordedEventKind =
  | 'window.changed'
  | 'mouse.click'
  | 'mouse.drag'
  | 'keyboard.text_input'
  | 'keyboard.shortcut';

export interface RecordedEvent {
  seq: number;
  ts: string;
  kind: RecordedEventKind;
  windowTitle?: string;
  processName?: string;
  focusedElement?: string;
  screenshot?: string;
  // window.changed
  title?: string;
  hwnd?: number;
  // mouse.click
  x?: number;
  y?: number;
  button?: 'left' | 'right' | 'middle';
  // mouse.drag
  from?: { x: number; y: number };
  to?: { x: number; y: number };
  // keyboard.text_input / keyboard.shortcut
  text?: string;
  keys?: string;
}

export interface RecordingOptions {
  maxDurationSeconds: number;
  screenshotMode: RecordingScreenshotMode;
}

export interface RecordingSessionFile {
  version: 1;
  id: string;
  startedAt: string;
  endedAt?: string;
  endReason?: RecordingEndReason;
  maxDurationSeconds: number;
  screenshotMode: RecordingScreenshotMode;
  sessionId: string | null;
  eventsPath: 'events.jsonl';
  eventCount?: number;
  screenshots?: string[];
}

/** Public status shared with the MCP tools (camelCase endReason follows the reference: maxDuration). */
export interface RecordingStatus {
  isRecording: boolean;
  recordingId: string | null;
  sessionId: string | null;
  startedAt: string | null;
  maxDurationSeconds: number;
  screenshotMode: RecordingScreenshotMode;
  eventsPath: string | null;
  metadataPath: string | null;
  sessionDirectoryPath: string | null;
  endReason?: RecordingToolEndReason;
  eventCount?: number;
  conflict?: boolean;
  error?: string;
}

export interface RecordingUiState extends RecordingStatus {
  endedAt?: string | null;
  /** E2E only: loopback control endpoint + token for synthetic events. */
  control?: { url: string; token: string };
}

export interface RecordingContinuePayload {
  sessionId: string;
  message: string;
  recordingId: string;
  mode: 'kept' | 'cancelled';
}

export function clampRecordingDuration(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return RECORDING_DEFAULT_DURATION_SECONDS;
  return Math.max(RECORDING_MIN_DURATION_SECONDS, Math.min(RECORDING_MAX_DURATION_SECONDS, Math.round(n)));
}

/** Validates event_stream_start arguments; invalid values throw instead of being silently coerced. */
export function normalizeRecordingOptions(input: unknown): RecordingOptions {
  const raw = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const hasDuration = raw.max_duration_seconds !== undefined && raw.max_duration_seconds !== null && raw.max_duration_seconds !== '';
  let maxDurationSeconds = RECORDING_DEFAULT_DURATION_SECONDS;
  if (hasDuration) {
    const n = Number(raw.max_duration_seconds);
    if (!Number.isFinite(n) || !Number.isInteger(n)) {
      throw new Error('max_duration_seconds must be an integer between 1 and 3600');
    }
    if (n < RECORDING_MIN_DURATION_SECONDS || n > RECORDING_MAX_DURATION_SECONDS) {
      throw new Error('max_duration_seconds must be between 1 and 3600');
    }
    maxDurationSeconds = n;
  }
  const rawMode = raw.screenshot_mode ?? raw.screenshotMode ?? 'off';
  const mode = String(rawMode).trim();
  if (!(RECORDING_SCREENSHOT_MODES as readonly string[]).includes(mode)) {
    throw new Error(`screenshot_mode must be one of ${RECORDING_SCREENSHOT_MODES.join(', ')}`);
  }
  return { maxDurationSeconds, screenshotMode: mode as RecordingScreenshotMode };
}

export function toToolEndReason(reason: RecordingEndReason | undefined): RecordingToolEndReason | undefined {
  if (!reason) return undefined;
  return reason === 'max_duration' ? 'maxDuration' : reason;
}

export function remainingRecordingSeconds(startedAt: string | null, maxDurationSeconds: number, now = Date.now()): number {
  if (!startedAt) return maxDurationSeconds;
  const start = Date.parse(startedAt);
  if (!Number.isFinite(start)) return maxDurationSeconds;
  return Math.max(0, Math.ceil((start + maxDurationSeconds * 1000 - now) / 1000));
}

export function formatRecordingElapsed(startedAt: string | null, now = Date.now()): string {
  if (!startedAt) return '00:00';
  const start = Date.parse(startedAt);
  const total = Number.isFinite(start) ? Math.max(0, Math.floor((now - start) / 1000)) : 0;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function isRecordingEventKind(kind: unknown): kind is RecordedEventKind {
  return (
    kind === 'window.changed' ||
    kind === 'mouse.click' ||
    kind === 'mouse.drag' ||
    kind === 'keyboard.text_input' ||
    kind === 'keyboard.shortcut'
  );
}

function intOr(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function cleanString(value: unknown, max = 240): string | undefined {
  if (typeof value !== 'string') return undefined;
  const s = value.replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : undefined;
}

export interface EventContext {
  windowTitle?: string;
  processName?: string;
  focusedElement?: string;
}

/**
 * Turns a raw control/helper payload into a recorded event. Unknown kinds and malformed shapes return null,
 * so a stray helper message never breaks the recording.
 */
export function buildRecordedEvent(
  payload: unknown,
  seq: number,
  ts: string,
  ctx: EventContext = {},
): RecordedEvent | null {
  if (!payload || typeof payload !== 'object') return null;
  const raw = payload as Record<string, unknown>;
  const kind = raw.kind ?? raw.type;
  if (!isRecordingEventKind(kind)) return null;
  const base: RecordedEvent = { seq, ts, kind };
  const windowTitle = cleanString(raw.windowTitle ?? raw.window_title, 200) ?? ctx.windowTitle;
  const processName = cleanString(raw.processName ?? raw.process_name, 80) ?? ctx.processName;
  const focusedElement = cleanString(raw.focusedElement ?? raw.focused_element, 200) ?? ctx.focusedElement;
  if (windowTitle) base.windowTitle = windowTitle;
  if (processName) base.processName = processName;
  if (focusedElement) base.focusedElement = focusedElement;

  if (kind === 'window.changed') {
    const title = cleanString(raw.title ?? raw.windowTitle, 200) ?? windowTitle;
    if (!title) return null;
    base.title = title;
    if (raw.hwnd !== undefined) base.hwnd = intOr(raw.hwnd);
  } else if (kind === 'mouse.click') {
    base.x = intOr(raw.x);
    base.y = intOr(raw.y);
    const b = String(raw.button ?? 'left').toLowerCase();
    base.button = b === 'right' || b === 'middle' ? b : 'left';
  } else if (kind === 'mouse.drag') {
    const from = (raw.from && typeof raw.from === 'object' ? raw.from : { x: raw.x1, y: raw.y1 }) as Record<string, unknown>;
    const to = (raw.to && typeof raw.to === 'object' ? raw.to : { x: raw.x2, y: raw.y2 }) as Record<string, unknown>;
    base.from = { x: intOr(from.x), y: intOr(from.y) };
    base.to = { x: intOr(to.x), y: intOr(to.y) };
    const b = String(raw.button ?? 'left').toLowerCase();
    base.button = b === 'right' || b === 'middle' ? b : 'left';
  } else if (kind === 'keyboard.text_input') {
    const text = typeof raw.text === 'string' ? raw.text.slice(0, 4000) : '';
    if (!text) return null;
    base.text = text;
  } else {
    const keys = cleanString(raw.keys ?? raw.key ?? raw.shortcut, 120);
    if (!keys) return null;
    base.keys = keys;
  }
  return base;
}

export interface HelperKeyEvent {
  type: 'key';
  vk: number;
  down: boolean;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  win?: boolean;
}

export interface HelperMouseEvent {
  type: 'mouse';
  action: 'click' | 'drag';
  button?: string;
  x?: number;
  y?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
}

export type HelperRawEvent = HelperKeyEvent | HelperMouseEvent;

const VK_NAMES: Record<number, string> = {
  0x08: 'Backspace',
  0x09: 'Tab',
  0x0d: 'Enter',
  0x1b: 'Escape',
  0x20: 'Space',
  0x21: 'PageUp',
  0x22: 'PageDown',
  0x23: 'End',
  0x24: 'Home',
  0x25: 'ArrowLeft',
  0x26: 'ArrowUp',
  0x27: 'ArrowRight',
  0x28: 'ArrowDown',
  0x2e: 'Delete',
  0x5b: 'Meta',
  0x5c: 'Meta',
  0xba: ';',
  0xbb: '=',
  0xbc: ',',
  0xbd: '-',
  0xbe: '.',
  0xbf: '/',
  0xc0: '`',
  0xdb: '[',
  0xdc: '\\',
  0xdd: ']',
  0xde: "'",
};

const MODIFIER_VKS = new Set([0x10, 0x11, 0x12, 0x5b, 0x5c, 0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5]);

export function vkToChar(vk: number, shift = false): string | null {
  if (vk >= 0x41 && vk <= 0x5a) return shift ? String.fromCharCode(vk) : String.fromCharCode(vk + 32);
  if (vk >= 0x30 && vk <= 0x39) {
    if (!shift) return String.fromCharCode(vk);
    return ')!@#$%^&*('.charAt(vk - 0x30) || null;
  }
  if (vk >= 0x60 && vk <= 0x69) return String(vk - 0x60);
  const plain: Record<number, string> = {
    0x20: ' ',
    0xba: ';',
    0xbb: '=',
    0xbc: ',',
    0xbd: '-',
    0xbe: '.',
    0xbf: '/',
    0xc0: '`',
    0xdb: '[',
    0xdc: '\\',
    0xdd: ']',
    0xde: "'",
  };
  if (vk in plain) return plain[vk];
  const shifted: Record<number, string> = {
    0xba: ':',
    0xbb: '+',
    0xbc: '<',
    0xbd: '_',
    0xbe: '>',
    0xbf: '?',
    0xc0: '~',
    0xdb: '{',
    0xdc: '|',
    0xdd: '}',
    0xde: '"',
  };
  return shift ? shifted[vk] ?? null : null;
}

export function vkLabel(vk: number): string {
  if (vk >= 0x41 && vk <= 0x5a) return String.fromCharCode(vk);
  if (vk >= 0x30 && vk <= 0x39) return String.fromCharCode(vk);
  if (vk >= 0x60 && vk <= 0x69) return `Num${vk - 0x60}`;
  if (vk >= 0x70 && vk <= 0x7b) return `F${vk - 0x6f}`;
  return VK_NAMES[vk] ?? `VK_${vk.toString(16).toUpperCase()}`;
}

export interface KeyConversionState {
  pendingText: string;
}

/**
 * Converts raw helper key/mouse events into the logical event stream: shortcuts with Ctrl/Alt/Win,
 * buffered text input (Enter or a shortcut flushes the buffer), clicks and drags.
 */
export function helperRawToRecorded(rawEvents: HelperRawEvent[], state: KeyConversionState): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const flush = () => {
    if (state.pendingText) {
      out.push({ kind: 'keyboard.text_input', text: state.pendingText });
      state.pendingText = '';
    }
  };
  for (const ev of rawEvents) {
    if (!ev || typeof ev !== 'object') continue;
    if (ev.type === 'mouse') {
      if (ev.action === 'drag') {
        out.push({
          kind: 'mouse.drag',
          from: { x: intOr(ev.x1), y: intOr(ev.y1) },
          to: { x: intOr(ev.x2), y: intOr(ev.y2) },
          button: ev.button ?? 'left',
        });
      } else if (ev.action === 'click') {
        flush();
        out.push({ kind: 'mouse.click', x: intOr(ev.x), y: intOr(ev.y), button: ev.button ?? 'left' });
      }
      continue;
    }
    if (ev.type !== 'key' || !ev.down) continue;
    const vk = intOr(ev.vk);
    if (MODIFIER_VKS.has(vk)) continue;
    const ctrl = Boolean(ev.ctrl);
    const alt = Boolean(ev.alt);
    const win = Boolean(ev.win);
    const shift = Boolean(ev.shift);
    if (ctrl || alt || win) {
      flush();
      const parts: string[] = [];
      if (ctrl) parts.push('Ctrl');
      if (alt) parts.push('Alt');
      if (shift) parts.push('Shift');
      if (win) parts.push('Win');
      parts.push(vkLabel(vk));
      out.push({ kind: 'keyboard.shortcut', keys: parts.join('+') });
      continue;
    }
    if (vk === 0x0d) {
      if (state.pendingText) {
        state.pendingText += '\n';
        flush();
      } else {
        out.push({ kind: 'keyboard.shortcut', keys: 'Enter' });
      }
      continue;
    }
    if (vk === 0x08) {
      state.pendingText = state.pendingText.slice(0, -1);
      continue;
    }
    const ch = vkToChar(vk, shift);
    if (ch !== null) {
      state.pendingText += ch;
      if (state.pendingText.length >= 4000) flush();
      continue;
    }
    flush();
    out.push({ kind: 'keyboard.shortcut', keys: `${shift && vk !== 0x09 ? 'Shift+' : ''}${vkLabel(vk)}` });
  }
  return out;
}

export interface RecordingSummary {
  events: number;
  counts: Record<RecordedEventKind, number>;
  durationMs: number;
  steps: string[];
}

export function summarizeRecordedEvents(events: RecordedEvent[]): RecordingSummary {
  const counts: Record<RecordedEventKind, number> = {
    'window.changed': 0,
    'mouse.click': 0,
    'mouse.drag': 0,
    'keyboard.text_input': 0,
    'keyboard.shortcut': 0,
  };
  const steps: string[] = [];
  let first = NaN;
  let last = NaN;
  for (const ev of events) {
    counts[ev.kind] += 1;
    const t = Date.parse(ev.ts);
    if (Number.isFinite(t)) {
      if (!Number.isFinite(first)) first = t;
      last = t;
    }
    const where = ev.focusedElement ? ` on ${ev.focusedElement}` : ev.windowTitle ? ` in ${ev.windowTitle}` : '';
    if (ev.kind === 'window.changed') steps.push(`Switch to window "${ev.title ?? ev.windowTitle ?? 'window'}"`);
    else if (ev.kind === 'mouse.click') steps.push(`Click ${ev.button ?? 'left'} at (${ev.x}, ${ev.y})${where}`);
    else if (ev.kind === 'mouse.drag') steps.push(`Drag from (${ev.from?.x}, ${ev.from?.y}) to (${ev.to?.x}, ${ev.to?.y})${where}`);
    else if (ev.kind === 'keyboard.text_input') steps.push(`Type "${(ev.text ?? '').replace(/\n/g, '\\n').slice(0, 80)}"${where}`);
    else steps.push(`Press ${ev.keys}${where}`);
  }
  return {
    events: events.length,
    counts,
    durationMs: Number.isFinite(first) && Number.isFinite(last) ? Math.max(0, last - first) : 0,
    steps,
  };
}

function kebabName(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'recorded-workflow'
  );
}

/** Local SKILL.md draft from the recorded steps (the agent may refine it before saving). */
export function draftSkillFromRecording(recordingId: string, events: RecordedEvent[], title = 'Recorded workflow'): {
  name: string;
  description: string;
  body: string;
} {
  const summary = summarizeRecordedEvents(events);
  const name = kebabName(title);
  const description = `Replays the demonstrated workflow "${title}" — ${summary.events} recorded step(s).`;
  const lines = [
    `# ${title}`,
    '',
    '## When to use',
    `Use this skill when the user asks to repeat the workflow recorded in ${recordingId}.`,
    '',
    '## Steps',
    ...(summary.steps.length > 0 ? summary.steps.map((s, i) => `${i + 1}. ${s}`) : ['1. Confirm the target window and inputs with the user.']),
    '',
    '## Verification',
    '- Check the result in the application window before finishing.',
    '- Never embed passwords, one-time codes or other secrets from the recording.',
  ];
  return { name, description, body: lines.join('\n') };
}
