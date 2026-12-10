export interface FrameBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FrameDisplay {
  id: number;
  bounds: FrameBounds;
}

/** The slice of BrowserWindow the frame manager needs (kept small so it can be unit-tested). */
export interface FrameWindowLike {
  setBounds(bounds: FrameBounds): void;
  showInactive(): void;
  hide(): void;
  destroy(): void;
  isDestroyed(): boolean;
  isVisible(): boolean;
}

export interface ScreenFramesDeps {
  getAllDisplays: () => FrameDisplay[];
  createWindow: (display: FrameDisplay) => FrameWindowLike;
  onDisplaysChanged: (cb: () => void) => () => void;
}

export const SCREEN_FRAME_TITLE = 'Skein screen frame';
export const SCREEN_FRAME_COLOR = '#73CD94';
export const SCREEN_FRAME_LINE_PX = 5;
export const SCREEN_FRAME_GLOW_PX = 26;
export const SCREEN_FRAME_GLOW_OPACITY = 0.25;

/** Mint line on the screen edge plus a soft inward glow; the page itself never takes input. */
export function buildScreenFrameHtml(): string {
  const glow = `rgba(115, 205, 148, ${SCREEN_FRAME_GLOW_OPACITY})`;
  return [
    '<!DOCTYPE html><html><head><meta charset="utf-8">',
    `<title>${SCREEN_FRAME_TITLE}</title>`,
    '<style>',
    'html,body{margin:0;width:100%;height:100%;background:transparent;overflow:hidden;pointer-events:none;}',
    `.frame{position:fixed;inset:0;box-sizing:border-box;border:${SCREEN_FRAME_LINE_PX}px solid ${SCREEN_FRAME_COLOR};`,
    `box-shadow:inset 0 0 ${SCREEN_FRAME_GLOW_PX}px ${Math.round(SCREEN_FRAME_GLOW_PX / 4)}px ${glow};pointer-events:none;}`,
    '</style></head><body><div class="frame" data-testid="screen-frame"></div></body></html>',
  ].join('');
}

export function buildScreenFrameUrl(): string {
  return `data:text/html;charset=utf-8,${encodeURIComponent(buildScreenFrameHtml())}`;
}

/**
 * One transparent, click-through, non-focusable always-on-top window per display, shown while a
 * computer-control tool call is active. Windows are rebuilt when displays are added/removed/resized.
 */
export class ScreenFramesManager {
  private windows = new Map<number, FrameWindowLike>();
  private visible = false;
  private unsubscribe: (() => void) | null = null;

  constructor(private deps: ScreenFramesDeps) {}

  public isVisible(): boolean {
    return this.visible;
  }

  public show(): void {
    this.visible = true;
    if (!this.unsubscribe) this.unsubscribe = this.deps.onDisplaysChanged(() => this.sync());
    this.sync();
  }

  public hide(): void {
    this.visible = false;
    for (const win of this.windows.values()) {
      if (!win.isDestroyed() && win.isVisible()) win.hide();
    }
  }

  /** Reconciles frame windows with the current displays. */
  public sync(): void {
    const displays = this.deps.getAllDisplays();
    const ids = new Set(displays.map((d) => d.id));
    for (const [id, win] of this.windows) {
      if (!ids.has(id) || win.isDestroyed()) {
        if (!win.isDestroyed()) win.destroy();
        this.windows.delete(id);
      }
    }
    if (!this.visible) return;
    for (const display of displays) {
      let win = this.windows.get(display.id);
      if (!win) {
        win = this.deps.createWindow(display);
        this.windows.set(display.id, win);
      } else {
        win.setBounds(display.bounds);
      }
      if (!win.isVisible()) win.showInactive();
    }
  }

  public getWindowCount(): number {
    return [...this.windows.values()].filter((w) => !w.isDestroyed()).length;
  }

  public destroyAll(): void {
    this.visible = false;
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const win of this.windows.values()) {
      if (!win.isDestroyed()) win.destroy();
    }
    this.windows.clear();
  }
}
