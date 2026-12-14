export const APPSHOT_SHORTCUTS = ['shiftShift', 'ctrlCtrl', 'altAlt', 'off'] as const;
export type AppshotShortcut = (typeof APPSHOT_SHORTCUTS)[number];

/** Settings → Computer use → AppShot: enabled=false and shortcut='off' both mean Off. */
export function effectiveAppshotShortcut(settings: { enabled?: boolean; shortcut?: string } | undefined | null): AppshotShortcut {
  if (!settings || settings.enabled === false) return 'off';
  const s = settings.shortcut;
  if (s === 'shiftShift' || s === 'ctrlCtrl' || s === 'altAlt') return s;
  return 'off';
}

/** Max time a modifier may be held for one "tap" (down → up). */
export const APPSHOT_TAP_MAX_HOLD_MS = 400;
/** Max gap between the release of the first tap and the press of the second tap. */
export const APPSHOT_DOUBLE_TAP_GAP_MS = 250;

export type ModifierGroup = 'shift' | 'ctrl' | 'alt';

export interface KeyEdgeEvent {
  /** Windows virtual-key code (WM_KEYDOWN / WM_KEYUP). */
  vk: number;
  down: boolean;
  /** Milliseconds on any monotonic clock (performance.now(), TickCount64…). */
  time: number;
}

const VK_GROUPS: Record<number, ModifierGroup> = {
  0x10: 'shift',
  0xa0: 'shift',
  0xa1: 'shift',
  0x11: 'ctrl',
  0xa2: 'ctrl',
  0xa3: 'ctrl',
  0x12: 'alt',
  0xa4: 'alt',
  0xa5: 'alt',
};

export function modifierGroupOfVk(vk: number): ModifierGroup | null {
  return VK_GROUPS[vk] ?? null;
}

export function modifierForShortcut(shortcut: AppshotShortcut): ModifierGroup | null {
  if (shortcut === 'shiftShift') return 'shift';
  if (shortcut === 'ctrlCtrl') return 'ctrl';
  if (shortcut === 'altAlt') return 'alt';
  return null;
}

type MachineState = 'idle' | 'down' | 'armed' | 'secondDown';

/**
 * Double-tap detector for a modifier key (both edges of two quick taps).
 * Tap = down + up within APPSHOT_TAP_MAX_HOLD_MS; the second tap must start within
 * APPSHOT_DOUBLE_TAP_GAP_MS after the first tap is released and triggers on its release.
 * The same machine is mirrored in the PowerShell helper (appshotScripts.ts).
 */
export class ModifierGestureMachine {
  private readonly modifier: ModifierGroup | null;
  private readonly maxHoldMs: number;
  private readonly gapMs: number;
  private state: MachineState = 'idle';
  private downAt = 0;
  private armedUpAt = 0;

  constructor(
    shortcut: AppshotShortcut,
    opts: { maxHoldMs?: number; gapMs?: number } = {},
  ) {
    this.modifier = modifierForShortcut(shortcut);
    this.maxHoldMs = opts.maxHoldMs ?? APPSHOT_TAP_MAX_HOLD_MS;
    this.gapMs = opts.gapMs ?? APPSHOT_DOUBLE_TAP_GAP_MS;
  }

  public get enabled(): boolean {
    return this.modifier !== null;
  }

  public reset(): void {
    this.state = 'idle';
    this.downAt = 0;
    this.armedUpAt = 0;
  }

  /** Feed one key edge; returns true exactly on the release edge that completes the double tap. */
  public onKeyEvent(ev: KeyEdgeEvent): boolean {
    const group = modifierGroupOfVk(ev.vk);
    if (!group) return false;
    if (!this.modifier || group !== this.modifier) {
      // Another modifier interrupts a half-finished sequence.
      this.reset();
      return false;
    }
    if (ev.down) {
      if (this.state === 'armed' && ev.time - this.armedUpAt <= this.gapMs) {
        this.state = 'secondDown';
        this.downAt = ev.time;
      } else {
        this.state = 'down';
        this.downAt = ev.time;
      }
      return false;
    }
    // up edge
    if (this.state === 'secondDown') {
      const held = ev.time - this.downAt;
      this.reset();
      return held >= 0 && held <= this.maxHoldMs;
    }
    if (this.state === 'down') {
      const held = ev.time - this.downAt;
      if (held >= 0 && held <= this.maxHoldMs) {
        this.state = 'armed';
        this.armedUpAt = ev.time;
      } else {
        this.reset();
      }
      return false;
    }
    this.reset();
    return false;
  }
}

export interface AppShotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AppShotDisplay {
  /** Display bounds in DIP (Electron screen coordinates). */
  bounds: AppShotRect;
  scaleFactor: number;
}

/** Physical (DPI-aware Win32) rectangle of a display. */
export function physicalDisplayRect(display: AppShotDisplay): AppShotRect {
  const s = display.scaleFactor || 1;
  return {
    x: Math.round(display.bounds.x * s),
    y: Math.round(display.bounds.y * s),
    width: Math.round(display.bounds.width * s),
    height: Math.round(display.bounds.height * s),
  };
}

function intersectionArea(a: AppShotRect, b: AppShotRect): number {
  const x = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return x * y;
}

/** The display that shows most of the window (window rect is in physical pixels). */
export function pickDisplayForWindow(windowRect: AppShotRect, displays: AppShotDisplay[]): number {
  let best = -1;
  let bestArea = -1;
  displays.forEach((d, index) => {
    const area = intersectionArea(windowRect, physicalDisplayRect(d));
    if (area > bestArea) {
      bestArea = area;
      best = index;
    }
  });
  return best;
}

/**
 * Crop rectangle inside the captured screen thumbnail (physical pixel thumbnail of the display).
 * windowRect is the DPI-aware Win32 rect; display bounds are DIP. Clamped to the thumbnail.
 */
export function computeAppShotCrop(
  windowRect: AppShotRect,
  display: AppShotDisplay,
  thumb: { width: number; height: number },
): AppShotRect {
  const phys = physicalDisplayRect(display);
  if (phys.width <= 0 || phys.height <= 0 || thumb.width <= 0 || thumb.height <= 0) {
    throw new Error('Display or capture has no size');
  }
  const sx = thumb.width / phys.width;
  const sy = thumb.height / phys.height;
  const x0 = Math.max(0, Math.round((windowRect.x - phys.x) * sx));
  const y0 = Math.max(0, Math.round((windowRect.y - phys.y) * sy));
  const x1 = Math.min(thumb.width, Math.round((windowRect.x - phys.x + windowRect.width) * sx));
  const y1 = Math.min(thumb.height, Math.round((windowRect.y - phys.y + windowRect.height) * sy));
  const width = x1 - x0;
  const height = y1 - y0;
  if (width < 2 || height < 2) throw new Error('Foreground window is outside the captured display');
  return { x: x0, y: y0, width, height };
}

export function sanitizeAppShotTitle(title: string | undefined | null): string {
  const clean = String(title ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > 70 ? `${clean.slice(0, 69)}…` : clean;
}

export function appshotAttachmentName(title: string | undefined | null): string {
  return `AppShot · ${sanitizeAppShotTitle(title) || 'Window'}`;
}

export function isAppshotAttachmentName(name: string | undefined | null): boolean {
  return typeof name === 'string' && name.startsWith('AppShot · ');
}
