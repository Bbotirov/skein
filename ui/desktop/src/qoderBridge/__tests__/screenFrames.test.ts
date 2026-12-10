import { describe, expect, it } from 'vitest';
import {
  buildScreenFrameHtml,
  ScreenFramesManager,
  SCREEN_FRAME_COLOR,
  SCREEN_FRAME_FADE_PX,
  SCREEN_FRAME_PEAK_OPACITY,
  SCREEN_FRAME_HAIRLINE_OPACITY,
  screenFrameAlphaStops,
  type FrameBounds,
  type FrameDisplay,
  type FrameWindowLike,
} from '../screenFrames';

class FakeWin implements FrameWindowLike {
  visible = false;
  destroyed = false;
  constructor(public bounds: FrameBounds) {}
  setBounds(b: FrameBounds) { this.bounds = b; }
  showInactive() { this.visible = true; }
  hide() { this.visible = false; }
  destroy() { this.destroyed = true; this.visible = false; }
  isDestroyed() { return this.destroyed; }
  isVisible() { return this.visible; }
}

function setup(displays: FrameDisplay[]) {
  const created: FakeWin[] = [];
  let changed: (() => void) | null = null;
  let unsubscribed = false;
  const mgr = new ScreenFramesManager({
    getAllDisplays: () => displays,
    createWindow: (d) => {
      const w = new FakeWin(d.bounds);
      created.push(w);
      return w;
    },
    onDisplaysChanged: (cb) => {
      changed = cb;
      return () => {
        unsubscribed = true;
      };
    },
  });
  return { mgr, created, fire: () => changed?.(), isUnsubscribed: () => unsubscribed };
}

const D1 = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
const D2 = { id: 2, bounds: { x: 1920, y: 0, width: 2560, height: 1440 } };

describe('green screen frames', () => {
  it('shows a frame per display and hides them all', () => {
    const { mgr, created } = setup([D1, D2]);
    expect(mgr.getWindowCount()).toBe(0);
    mgr.show();
    expect(created.map((w) => [w.bounds.x, w.visible])).toEqual([[0, true], [1920, true]]);
    mgr.hide();
    expect(created.every((w) => !w.visible && !w.destroyed)).toBe(true);
    mgr.show();
    expect(created).toHaveLength(2);
    expect(created.every((w) => w.visible)).toBe(true);
  });

  it('rebuilds on display-added / removed', () => {
    const displays = [D1];
    const { mgr, created, fire } = setup(displays);
    mgr.show();
    displays.push(D2);
    fire();
    expect(mgr.getWindowCount()).toBe(2);
    expect(created[1].visible).toBe(true);
    displays.splice(0, 1);
    fire();
    expect(created[0].destroyed).toBe(true);
    expect(mgr.getWindowCount()).toBe(1);
  });

  it('does not show frames for displays that appear while hidden', () => {
    const displays = [D1];
    const { mgr, created, fire } = setup(displays);
    mgr.show();
    mgr.hide();
    displays.push(D2);
    fire();
    expect(created).toHaveLength(1);
  });

  it('destroyAll closes windows and listeners', () => {
    const { mgr, created, isUnsubscribed } = setup([D1, D2]);
    mgr.show();
    mgr.destroyAll();
    expect(created.every((w) => w.destroyed)).toBe(true);
    expect(isUnsubscribed()).toBe(true);
    expect(mgr.isVisible()).toBe(false);
  });

  it('renders a diffuse mint glow (no solid line), fading inward, with no pointer events', () => {
    const html = buildScreenFrameHtml();
    expect(SCREEN_FRAME_COLOR).toBe('#73CD94');
    expect(html).not.toMatch(/border:\d+px solid/);
    expect(html).toContain('pointer-events:none');
    expect(html).toContain('data-frame-style="diffuse"');
    for (const dir of ['to bottom', 'to top', 'to right', 'to left']) expect(html).toContain(`linear-gradient(${dir}`);
    const hair = /inset 0 0 0 1px rgba\(115, 205, 148, ([\d.]+)\)/.exec(html);
    expect(Number(hair?.[1])).toBeLessThanOrEqual(0.5);
    expect(SCREEN_FRAME_FADE_PX).toBeGreaterThanOrEqual(40);
    expect(SCREEN_FRAME_FADE_PX).toBeLessThanOrEqual(70);
  });

  it('alpha profile decreases smoothly from a peak below the old frame to zero', () => {
    const stops = screenFrameAlphaStops();
    expect(stops[0].alpha).toBe(SCREEN_FRAME_PEAK_OPACITY);
    expect(SCREEN_FRAME_PEAK_OPACITY).toBeLessThanOrEqual(0.35);
    // Hairline composited over the glow peak: the visible edge pixel stays within the 0.5 ceiling.
    expect(1 - (1 - SCREEN_FRAME_HAIRLINE_OPACITY) * (1 - SCREEN_FRAME_PEAK_OPACITY)).toBeLessThanOrEqual(0.5);
    expect(stops[stops.length - 1].alpha).toBe(0);
    for (let i = 1; i < stops.length; i += 1) {
      expect(stops[i].alpha).toBeLessThan(stops[i - 1].alpha);
      // no hard step: each segment drops less than half of the peak
      expect(stops[i - 1].alpha - stops[i].alpha).toBeLessThan(SCREEN_FRAME_PEAK_OPACITY / 2);
    }
  });
});
