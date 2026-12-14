import { describe, expect, it } from 'vitest';
import {
  APPSHOT_DOUBLE_TAP_GAP_MS,
  APPSHOT_TAP_MAX_HOLD_MS,
  ModifierGestureMachine,
  appshotAttachmentName,
  computeAppShotCrop,
  isAppshotAttachmentName,
  modifierForShortcut,
  modifierGroupOfVk,
  physicalDisplayRect,
  pickDisplayForWindow,
  sanitizeAppShotTitle,
  type AppShotDisplay,
} from '../appshot';

const SHIFT = 0xa0;
const CTRL = 0xa2;
const KEY_A = 0x41;

function tap(m: ModifierGestureMachine, vk: number, downAt: number, holdMs = 60): boolean {
  const firedOnDown = m.onKeyEvent({ vk, down: true, time: downAt });
  const firedOnUp = m.onKeyEvent({ vk, down: false, time: downAt + holdMs });
  return firedOnDown || firedOnUp;
}

describe('S22a AppShot modifier state machine', () => {
  it('fires on the release edge of the second tap of the selected modifier', () => {
    const m = new ModifierGestureMachine('shiftShift');
    expect(m.enabled).toBe(true);
    expect(tap(m, SHIFT, 1000, 60)).toBe(false);
    // second tap starts within the gap window
    expect(m.onKeyEvent({ vk: SHIFT, down: true, time: 1000 + 60 + 120 })).toBe(false);
    expect(m.onKeyEvent({ vk: SHIFT, down: false, time: 1000 + 60 + 120 + 50 })).toBe(true);
    // state resets after the trigger: a third tap stays silent
    expect(tap(m, SHIFT, 2000, 50)).toBe(false);
    expect(tap(m, SHIFT, 2200, 50)).toBe(true);
  });

  it('ignores a slow double tap, long holds and other modifiers', () => {
    const m = new ModifierGestureMachine('shiftShift');
    expect(tap(m, SHIFT, 0, 50)).toBe(false);
    // second press starts 251 ms after the first release: too late, becomes a new first tap
    const lateDown = 50 + APPSHOT_DOUBLE_TAP_GAP_MS + 1;
    expect(m.onKeyEvent({ vk: SHIFT, down: true, time: lateDown })).toBe(false);
    expect(m.onKeyEvent({ vk: SHIFT, down: false, time: lateDown + 40 })).toBe(false);
    // its follow-up tap in time does fire (the late tap armed the machine)
    expect(tap(m, SHIFT, lateDown + 40 + 100, 40)).toBe(true);

    // Holding the modifier longer than the tap limit never counts.
    expect(tap(m, SHIFT, 5000, APPSHOT_TAP_MAX_HOLD_MS + 10)).toBe(false);
    expect(tap(m, SHIFT, 5200, 40)).toBe(false);

    // Ctrl is not the configured modifier and also interrupts a pending Shift tap.
    expect(tap(m, CTRL, 6000, 40)).toBe(false);
    expect(tap(m, CTRL, 6100, 40)).toBe(false);
    expect(tap(m, SHIFT, 7000, 40)).toBe(false);
    expect(tap(m, CTRL, 7060, 40)).toBe(false);
    expect(tap(m, SHIFT, 7200, 40)).toBe(false);

    // Non-modifier keys between taps do not trigger or reset anything.
    expect(tap(m, SHIFT, 8000, 40)).toBe(false);
    expect(m.onKeyEvent({ vk: KEY_A, down: true, time: 8050 })).toBe(false);
    expect(m.onKeyEvent({ vk: KEY_A, down: false, time: 8070 })).toBe(false);
    expect(tap(m, SHIFT, 8100, 40)).toBe(true);
  });

  it('maps shortcuts and modifier keys, and Off never fires', () => {
    expect(modifierForShortcut('shiftShift')).toBe('shift');
    expect(modifierForShortcut('ctrlCtrl')).toBe('ctrl');
    expect(modifierForShortcut('altAlt')).toBe('alt');
    expect(modifierForShortcut('off')).toBeNull();
    expect(modifierGroupOfVk(0x10)).toBe('shift');
    expect(modifierGroupOfVk(0xa1)).toBe('shift');
    expect(modifierGroupOfVk(0xa3)).toBe('ctrl');
    expect(modifierGroupOfVk(0xa5)).toBe('alt');
    expect(modifierGroupOfVk(KEY_A)).toBeNull();

    const off = new ModifierGestureMachine('off');
    expect(off.enabled).toBe(false);
    expect(tap(off, SHIFT, 0, 30)).toBe(false);
    expect(tap(off, SHIFT, 80, 30)).toBe(false);

    const ctrl = new ModifierGestureMachine('ctrlCtrl');
    expect(tap(ctrl, CTRL, 100, 40)).toBe(false);
    expect(tap(ctrl, CTRL, 200, 40)).toBe(true);
    expect(tap(ctrl, SHIFT, 300, 40)).toBe(false);
    expect(tap(ctrl, SHIFT, 360, 40)).toBe(false);

    const alt = new ModifierGestureMachine('altAlt');
    expect(tap(alt, 0xa5, 100, 40)).toBe(false);
    expect(tap(alt, 0xa5, 200, 40)).toBe(true);
  });

  it('a key-up without a matching key-down is ignored', () => {
    const m = new ModifierGestureMachine('shiftShift');
    expect(m.onKeyEvent({ vk: SHIFT, down: false, time: 100 })).toBe(false);
    expect(m.onKeyEvent({ vk: SHIFT, down: false, time: 150 })).toBe(false);
  });
});

describe('S22a AppShot crop math and naming', () => {
  const display: AppShotDisplay = { bounds: { x: 0, y: 0, width: 1536, height: 864 }, scaleFactor: 1.25 };

  it('converts DIP display bounds to physical pixels', () => {
    expect(physicalDisplayRect(display)).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
    expect(physicalDisplayRect({ bounds: { x: 100, y: 50, width: 1000, height: 500 }, scaleFactor: 1 })).toEqual({ x: 100, y: 50, width: 1000, height: 500 });
  });

  it('crops the foreground window rect out of the captured screen thumbnail', () => {
    const win = { x: 250, y: 100, width: 800, height: 600 };
    // Thumbnail at full physical size.
    expect(computeAppShotCrop(win, display, { width: 1920, height: 1080 })).toEqual({ x: 250, y: 100, width: 800, height: 600 });
    // Scaled thumbnail (1600x900 from 1920x1080).
    expect(computeAppShotCrop(win, display, { width: 1600, height: 900 })).toEqual({ x: 208, y: 83, width: 667, height: 500 });
    // Window partly off-screen is clamped to the thumbnail.
    const clamped = computeAppShotCrop({ x: -100, y: 900, width: 400, height: 400 }, display, { width: 1920, height: 1080 });
    expect(clamped).toEqual({ x: 0, y: 900, width: 300, height: 180 });
    // Fully off-screen / degenerate rects throw.
    expect(() => computeAppShotCrop({ x: 3000, y: 0, width: 100, height: 100 }, display, { width: 1920, height: 1080 })).toThrow();
    expect(() => computeAppShotCrop(win, display, { width: 0, height: 0 })).toThrow();
  });

  it('picks the display with the largest overlap with the window', () => {
    const displays: AppShotDisplay[] = [
      { bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
      { bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
    ];
    expect(pickDisplayForWindow({ x: 100, y: 100, width: 600, height: 400 }, displays)).toBe(0);
    expect(pickDisplayForWindow({ x: 2000, y: 100, width: 600, height: 400 }, displays)).toBe(1);
    // Mostly on the second display.
    expect(pickDisplayForWindow({ x: 1700, y: 100, width: 600, height: 400 }, displays)).toBe(1);
    expect(pickDisplayForWindow({ x: 5000, y: 100, width: 600, height: 400 }, displays)).toBe(0);
  });

  it('builds the "AppShot · title" chip name and sanitizes titles', () => {
    expect(appshotAttachmentName('  Invoice   –  Edge  ')).toBe('AppShot · Invoice – Edge');
    expect(appshotAttachmentName('')).toBe('AppShot · Window');
    expect(appshotAttachmentName(undefined)).toBe('AppShot · Window');
    expect(sanitizeAppShotTitle('x'.repeat(100)).length).toBe(70);
    expect(isAppshotAttachmentName('AppShot · Notes')).toBe(true);
    expect(isAppshotAttachmentName('AppShot Notes')).toBe(false);
  });
});
