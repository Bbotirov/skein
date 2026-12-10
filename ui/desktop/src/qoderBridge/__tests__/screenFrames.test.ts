import { describe, expect, it } from 'vitest';
import {
  buildScreenFrameHtml,
  ScreenFramesManager,
  SCREEN_FRAME_COLOR,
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

  it('renders a mint 5px line with a soft inward glow and no pointer events', () => {
    const html = buildScreenFrameHtml();
    expect(SCREEN_FRAME_COLOR).toBe('#73CD94');
    expect(html).toContain('border:5px solid #73CD94');
    expect(html).toMatch(/box-shadow:inset 0 0 26px \dpx rgba\(115, 205, 148, 0\.25\)/);
    expect(html).toContain('pointer-events:none');
  });
});
