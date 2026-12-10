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
/** Diffuse edge glow: no solid border, a soft mint haze fading inward over this many px. */
export const SCREEN_FRAME_FADE_PX = 56;
/** Peak opacity right at the screen edge (the old frame was a solid 5 px line + 0.25 glow). */
export const SCREEN_FRAME_PEAK_OPACITY = 0.34;
/**
 * Hairline on the very edge so the frame still reads on light backgrounds. It sits on top of the
 * glow's peak, so the visible edge pixel is 1 - (1 - 0.24) * (1 - 0.34) ≈ 0.5, the spec's ceiling.
 */
export const SCREEN_FRAME_HAIRLINE_OPACITY = 0.24;

/**
 * Alpha profile from the edge (offset 0) to the end of the fade (offset 1). Ease-out curve, strictly
 * decreasing, ending at 0, so the edge reads as a glow instead of a line.
 */
export function screenFrameAlphaStops(): Array<{ offset: number; alpha: number }> {
  const offsets = [0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 1];
  return offsets.map((offset) => ({
    offset,
    alpha: Number((SCREEN_FRAME_PEAK_OPACITY * (1 - offset) ** 2).toFixed(4)),
  }));
}

function edgeGradient(direction: string): string {
  const stops = screenFrameAlphaStops()
    .map(({ offset, alpha }) => `rgba(115, 205, 148, ${alpha}) ${Math.round(offset * SCREEN_FRAME_FADE_PX)}px`)
    .join(', ');
  return `linear-gradient(${direction}, ${stops})`;
}

/** Four edge gradients toward the centre plus a faint hairline; the page itself never takes input. */
export function buildScreenFrameHtml(): string {
  const f = SCREEN_FRAME_FADE_PX;
  const hairline = `rgba(115, 205, 148, ${SCREEN_FRAME_HAIRLINE_OPACITY})`;
  return [
    '<!DOCTYPE html><html><head><meta charset="utf-8">',
    `<title>${SCREEN_FRAME_TITLE}</title>`,
    '<style>',
    'html,body{margin:0;width:100%;height:100%;background:transparent;overflow:hidden;pointer-events:none;}',
    '.frame{position:fixed;inset:0;box-sizing:border-box;pointer-events:none;',
    `box-shadow:inset 0 0 0 1px ${hairline};`,
    `background-image:${edgeGradient('to bottom')},${edgeGradient('to top')},${edgeGradient('to right')},${edgeGradient('to left')};`,
    `background-size:100% ${f}px,100% ${f}px,${f}px 100%,${f}px 100%;`,
    'background-position:top left,bottom left,top left,top right;',
    'background-repeat:no-repeat;}',
    '</style></head><body><div class="frame" data-testid="screen-frame" data-frame-style="diffuse"></div></body></html>',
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
