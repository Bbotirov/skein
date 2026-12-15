import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, Menu, globalShortcut, screen } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc';
import { COMPUTER_CONTROL_HIDE_DELAY_MS, type ComputerUseBannerState } from '../shared/computerUse';
import { computePetWindowPlacement, petPointerSample, type DesktopPetState, type PetActionPayload, type PetPhase } from '../shared/pet';
import type { OverlayBridgeHooks } from './registerBridge';
import { PetActivityModel } from './petActivity';
import {
  buildScreenFrameUrl,
  SCREEN_FRAME_TITLE,
  ScreenFramesManager,
  type FrameDisplay,
} from './screenFrames';

function createScreenFrameWindow(display: FrameDisplay): BrowserWindow {
  const win = new BrowserWindow({
    ...display.bounds,
    title: SCREEN_FRAME_TITLE,
    frame: false,
    transparent: true,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    focusable: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  win.setIgnoreMouseEvents(true);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Windows may clamp the initial size to the work area; pin the full display bounds.
  win.setBounds(display.bounds);
  void win.loadURL(buildScreenFrameUrl());
  return win;
}

export function createScreenFramesManager(): ScreenFramesManager {
  return new ScreenFramesManager({
    getAllDisplays: () => screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds })),
    createWindow: createScreenFrameWindow,
    onDisplaysChanged: (cb) => {
      const events = ['display-added', 'display-removed', 'display-metrics-changed'] as const;
      for (const ev of events) screen.on(ev as 'display-added', cb);
      return () => {
        for (const ev of events) screen.removeListener(ev as 'display-added', cb);
      };
    },
  });
}

const POINTER_SAMPLE_MS = 120;
/** Reasoning deltas reach the pet at most this often. */
const PET_THINKING_THROTTLE_MS = 150;
/** Largest pet window the renderer may ask for (bubble + sprite). */
const PET_MAX_LAYOUT = { width: 720, height: 640 };

export { petPointerSample };

const BANNER_WIDTH = 500;
const BANNER_HEIGHT = 60;

export class ComputerUseOverlayManager implements OverlayBridgeHooks {
  private bannerWin: BrowserWindow | null = null;
  /** S24-M: the floating desktop pet (surface=pet). */
  private petWin: BrowserWindow | null = null;
  /** Qoduck's own bottom-right screen anchor (the sprite column stays pinned across bubble expand/collapse). */
  private petAnchor: { rightX: number; bottomY: number } | null = null;
  private petDrag: { cursorX: number; cursorY: number; anchorRightX: number; anchorBottomY: number } | null = null;
  /** S25: cursor sampling for the look poses; runs only while the pet window is open. */
  private pointerTimer: NodeJS.Timeout | null = null;
  private lastPointerKey: string | undefined;
  private onPetHidden: (() => void) | null = null;
  private onPetBubbleChanged: ((open: boolean) => void) | null = null;
  /** S25: activity cards and the phase they give the pet. */
  private activity = new PetActivityModel();
  private activityTimer: NodeJS.Timeout | null = null;
  private thinkingTimer: NodeJS.Timeout | null = null;
  /** S25: size the pet surface asked for (bubble + sprite); null = sprite only. */
  private petLayout: { width: number; height: number } | null = null;
  private appUrlResolver: (() => URL) | null = null;
  private getMainWin: () => BrowserWindow | null;
  private onAbortSession: (sessionId: string) => Promise<boolean>;
  private resolveShotPath: (filename: string) => string;

  private activeComputerTools = new Map<string, { sessionId: string; toolName: string }>();
  private activeSessionId: string | null = null;
  private demoMode = false;
  private escRegistered = false;
  /** S20-G: the HUD lingers a moment after the last control tool so a series of actions does not flicker. */
  private hideTimer: NodeJS.Timeout | null = null;
  private screenFrames: ScreenFramesManager | null = null;

  private bannerState: ComputerUseBannerState = {
    active: false,
    sessionId: null,
    toolName: null,
  };

  private petState: DesktopPetState = {
    enabled: false,
    activePetId: 'qoduck',
    phase: 'idle',
    sizePercent: 100,
    activityWidth: 380,
    activityOpen: false,
    activeTaskId: null,
    activeTaskTitle: 'Skein',
    activeDetail: 'Ready',
    tasks: [],
    bubbleOpen: true,
    bubbleSide: 'left',
  };

  constructor(opts: {
    getMainWindow: () => BrowserWindow | null;
    abortSession: (sessionId: string) => Promise<boolean>;
    resolveShotPath: (filename: string) => string;
  }) {
    this.getMainWin = opts.getMainWindow;
    this.onAbortSession = opts.abortSession;
    this.resolveShotPath = opts.resolveShotPath;
  }

  public setAppUrlResolver(resolver: () => URL): void {
    this.appUrlResolver = resolver;
  }

  /** Hidden overlay windows are destroyed after this long, so an idle app keeps one renderer. */
  private static readonly RELEASE_AFTER_MS = 60_000;
  private releaseTimers = new Map<'banner', ReturnType<typeof setTimeout>>();

  private cancelRelease(which: 'banner'): void {
    const t = this.releaseTimers.get(which);
    if (t) clearTimeout(t);
    this.releaseTimers.delete(which);
  }

  private hideAndRelease(which: 'banner'): void {
    const win = this.bannerWin;
    if (!win || win.isDestroyed()) return;
    if (win.isVisible()) win.hide();
    this.cancelRelease(which);
    this.releaseTimers.set(
      which,
      setTimeout(() => {
        this.releaseTimers.delete(which);
        if (!win.isDestroyed() && !win.isVisible()) win.destroy();
      }, ComputerUseOverlayManager.RELEASE_AFTER_MS),
    );
  }

  private showOverlay(which: 'banner'): void {
    this.cancelRelease(which);
    const win = this.ensureBannerWindow();
    if (!win || win.isDestroyed()) return;
    win.setAlwaysOnTop(true, 'screen-saver');
    if (!win.isVisible()) win.showInactive();
  }

  private async whenLoaded(win: BrowserWindow): Promise<void> {
    if (!win.webContents.isLoading()) return;
    await new Promise<void>((resolve) => {
      win.webContents.once('did-finish-load', () => resolve());
      setTimeout(resolve, 10_000);
    });
    await new Promise((r) => setTimeout(r, 300));
  }

  private buildSurfaceUrl(surface: 'computer-use-banner' | 'pet'): string {
    const base = this.appUrlResolver?.();
    if (!base) {
      throw new Error('App URL resolver not set for overlay surface');
    }
    const url = new URL(base.toString());
    url.searchParams.set('surface', surface);
    return url.toString();
  }

  private createOverlayWindow(opts: {
    surface: 'computer-use-banner' | 'pet';
    x: number;
    y: number;
    width: number;
    height: number;
    focusable: boolean;
  }): BrowserWindow {
    const win = new BrowserWindow({
      x: opts.x,
      y: opts.y,
      width: opts.width,
      height: opts.height,
      frame: false,
      transparent: true,
      hasShadow: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      maximizable: false,
      minimizable: false,
      focusable: opts.focusable,
      show: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
        partition: 'persist:goose',
      },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    void win.loadURL(this.buildSurfaceUrl(opts.surface));
    return win;
  }

  private ensureBannerWindow(): BrowserWindow | null {
    if (this.bannerWin && !this.bannerWin.isDestroyed()) {
      return this.bannerWin;
    }
    if (!this.appUrlResolver) return null;
    const area = screen.getPrimaryDisplay().workArea;
    const x = area.x + Math.round((area.width - BANNER_WIDTH) / 2);
    const y = area.y + 12;
    this.bannerWin = this.createOverlayWindow({
      surface: 'computer-use-banner',
      x,
      y,
      width: BANNER_WIDTH,
      height: BANNER_HEIGHT,
      focusable: true,
    });
    this.bannerWin.once('closed', () => {
      this.bannerWin = null;
    });
    return this.bannerWin;
  }

  private broadcastBannerState(): void {
    const targets = [this.bannerWin, this.getMainWin()];
    for (const win of targets) {
      if (win && !win.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.COMPUTER_USE_BANNER_CHANGED, this.bannerState);
      }
    }
  }

  private petSpriteColWidth(): number {
    const sprite = Math.max(2, Math.round((128 * this.petState.sizePercent) / 100 / 2) * 2);
    return Math.max(sprite + 24, 120);
  }

  /** Window size for the sprite plus the hover toolbar; follows Settings → Desktop pet → size. */
  private petBounds(): { width: number; height: number } {
    const sprite = Math.max(2, Math.round((128 * this.petState.sizePercent) / 100 / 2) * 2);
    const base = { width: this.petSpriteColWidth(), height: sprite + 44 };
    if (!this.petLayout) return base;
    return {
      width: Math.min(PET_MAX_LAYOUT.width, Math.max(base.width, this.petLayout.width)),
      height: Math.min(PET_MAX_LAYOUT.height, Math.max(base.height, this.petLayout.height)),
    };
  }

  private ensurePetWindow(): BrowserWindow | null {
    if (this.petWin && !this.petWin.isDestroyed()) return this.petWin;
    if (!this.appUrlResolver) return null;
    const area = screen.getPrimaryDisplay().workArea;
    if (!this.petAnchor) {
      this.petAnchor = { rightX: area.x + area.width - 24, bottomY: area.y + area.height - 24 };
    }
    const { width, height } = this.petBounds();
    const placed = computePetWindowPlacement({
      anchorRightX: this.petAnchor.rightX,
      anchorBottomY: this.petAnchor.bottomY,
      spriteColWidth: this.petSpriteColWidth(),
      windowWidth: width,
      windowHeight: height,
      workArea: area,
    });
    if (this.petState.bubbleSide !== placed.bubbleSide) {
      this.petState = { ...this.petState, bubbleSide: placed.bubbleSide };
    }
    this.petWin = this.createOverlayWindow({
      surface: 'pet',
      x: placed.x,
      y: placed.y,
      width: placed.width,
      height: placed.height,
      focusable: false,
    });
    this.petWin.setTitle('Skein pet');
    this.petWin.webContents.once('did-finish-load', () => this.broadcastPetState());
    this.petWin.once('closed', () => {
      this.petWin = null;
    });
    return this.petWin;
  }

  private syncPointerSampling(): void {
    const want = Boolean(this.petWin && !this.petWin.isDestroyed() && this.petState.enabled);
    if (want && !this.pointerTimer) {
      this.lastPointerKey = undefined;
      this.pointerTimer = setInterval(() => this.samplePointer(), POINTER_SAMPLE_MS);
      this.pointerTimer.unref?.();
    } else if (!want && this.pointerTimer) {
      clearInterval(this.pointerTimer);
      this.pointerTimer = null;
    }
  }

  private syncPointerSamplingSoon(): void {
    setImmediate(() => this.syncPointerSampling());
  }

  private samplePointer(): void {
    const win = this.petWin;
    if (!win || win.isDestroyed() || !win.isVisible() || this.petDrag) return;
    const b = win.getBounds();
    const cur = screen.getCursorScreenPoint();
    const sprite = Math.max(2, Math.round((128 * this.petState.sizePercent) / 100 / 2) * 2);
    const col = this.petSpriteColWidth();
    const centerX = this.petState.bubbleSide === 'right' ? b.x + col / 2 : b.x + b.width - col / 2;
    const centerY = b.y + b.height - 6 - 28 - sprite / 2;
    const sample = petPointerSample(cur.x - centerX, cur.y - centerY, sprite);
    const key = `${sample.withinRadius}|${Boolean(sample.onPet)}|${sample.direction ?? 'none'}`;
    if (key === this.lastPointerKey) return;
    this.lastPointerKey = key;
    win.webContents.send(IPC_CHANNELS.PET_POINTER_SAMPLE, sample);
  }

  private syncPetWindow(): void {
    this.syncPointerSamplingSoon();
    if (!this.petState.enabled) {
      if (this.petWin && !this.petWin.isDestroyed()) this.petWin.destroy();
      this.petWin = null;
      return;
    }
    const win = this.ensurePetWindow();
    if (!win || win.isDestroyed()) return;
    const { width, height } = this.petBounds();
    const b = win.getBounds();
    if (!this.petAnchor) {
      const col = this.petSpriteColWidth();
      this.petAnchor = {
        rightX: this.petState.bubbleSide === 'right' ? b.x + col : b.x + b.width,
        bottomY: b.y + b.height,
      };
    }
    const area = screen.getDisplayNearestPoint({ x: this.petAnchor.rightX, y: this.petAnchor.bottomY }).workArea;
    const placed = computePetWindowPlacement({
      anchorRightX: this.petAnchor.rightX,
      anchorBottomY: this.petAnchor.bottomY,
      spriteColWidth: this.petSpriteColWidth(),
      windowWidth: width,
      windowHeight: height,
      workArea: area,
    });
    if (this.petState.bubbleSide !== placed.bubbleSide) {
      this.petState = { ...this.petState, bubbleSide: placed.bubbleSide };
      this.broadcastPetState();
    }
    if (b.x !== placed.x || b.y !== placed.y || b.width !== placed.width || b.height !== placed.height) {
      win.setBounds({ x: placed.x, y: placed.y, width: placed.width, height: placed.height });
    }
    win.setAlwaysOnTop(true, 'screen-saver');
    if (!win.isVisible()) win.showInactive();
  }

  /** Called when the pet hides itself (Close pet), so the setting follows. */
  public setOnPetHidden(cb: () => void): void {
    this.onPetHidden = cb;
  }

  /** Called when the user toggles task cards visibility on the pet, so desktopPet.showTasks persists. */
  public setOnPetBubbleChanged(cb: (open: boolean) => void): void {
    this.onPetBubbleChanged = cb;
  }

  public setPetBubbleOpen(open: boolean): DesktopPetState {
    if (this.petState.bubbleOpen !== open) {
      this.petState = { ...this.petState, bubbleOpen: open };
      this.broadcastPetState();
    }
    return this.getPetState();
  }

  public isPetWindowOpen(): boolean {
    return Boolean(this.petWin && !this.petWin.isDestroyed() && this.petWin.isVisible());
  }

  public petWindowBounds(): { x: number; y: number; width: number; height: number } | null {
    return this.petWin && !this.petWin.isDestroyed() ? this.petWin.getBounds() : null;
  }

  /** Drag, toggle activity, context menu and Close pet from the pet window. */
  public handlePetAction(payload: PetActionPayload): boolean {
    const win = this.petWin && !this.petWin.isDestroyed() ? this.petWin : null;
    switch (payload.action) {
      case 'dragStart': {
        if (!win) return false;
        const c = screen.getCursorScreenPoint();
        const b = win.getBounds();
        const col = this.petSpriteColWidth();
        const anchor = this.petAnchor ?? {
          rightX: this.petState.bubbleSide === 'right' ? b.x + col : b.x + b.width,
          bottomY: b.y + b.height,
        };
        this.petAnchor = anchor;
        this.petDrag = { cursorX: c.x, cursorY: c.y, anchorRightX: anchor.rightX, anchorBottomY: anchor.bottomY };
        return true;
      }
      case 'dragMove': {
        if (!win || !this.petDrag) return false;
        const c = screen.getCursorScreenPoint();
        this.petAnchor = {
          rightX: this.petDrag.anchorRightX + (c.x - this.petDrag.cursorX),
          bottomY: this.petDrag.anchorBottomY + (c.y - this.petDrag.cursorY),
        };
        this.syncPetWindow();
        return true;
      }
      case 'dragEnd':
        this.petDrag = null;
        return true;
      case 'toggleActivity': {
        const nextOpen = !this.petState.bubbleOpen;
        this.petState = { ...this.petState, bubbleOpen: nextOpen };
        this.onPetBubbleChanged?.(nextOpen);
        this.broadcastPetState();
        return true;
      }
      case 'layout': {
        const w = Math.round(Number(payload.width));
        const h = Math.round(Number(payload.height));
        if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return false;
        const next = { width: w, height: h };
        if (this.petLayout?.width === next.width && this.petLayout?.height === next.height) return true;
        this.petLayout = next;
        if (this.petState.enabled) this.syncPetWindow();
        return true;
      }
      case 'stopTask': {
        if (!payload.sessionId) return false;
        void this.onAbortSession(payload.sessionId);
        return true;
      }
      case 'hidePet':
        this.setPetEnabled(false);
        this.onPetHidden?.();
        return true;
      case 'contextMenu': {
        if (!win) return false;
        Menu.buildFromTemplate([
          { label: 'Open Skein', click: () => this.focusMain() },
          { label: this.petState.bubbleOpen ? 'Hide tasks' : 'Show tasks', click: () => this.handlePetAction({ action: 'toggleActivity' }) },
          { type: 'separator' },
          { label: 'Close pet', click: () => this.handlePetAction({ action: 'hidePet' }) },
        ]).popup({ window: win });
        return true;
      }
      default:
        return false;
    }
  }

  private focusMain(): void {
    const main = this.getMainWin();
    if (!main || main.isDestroyed()) return;
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
  }

  /** Copies the activity model into the pet state (phase, cards) and re-arms the expiry timer. */
  private applyActivity(): void {
    if (this.thinkingTimer) {
      clearTimeout(this.thinkingTimer);
      this.thinkingTimer = null;
    }
    this.activity.tick();
    this.petState = {
      ...this.petState,
      tasks: this.activity.tasks(),
      ...(this.demoMode ? {} : { phase: this.activity.phase() }),
    };
    if (this.activityTimer) clearTimeout(this.activityTimer);
    this.activityTimer = null;
    const deadline = this.activity.nextDeadline();
    if (deadline !== null) {
      this.activityTimer = setTimeout(() => {
        this.activityTimer = null;
        this.applyActivity();
        this.broadcastPetState();
      }, Math.max(50, deadline - Date.now() + 20));
      this.activityTimer.unref?.();
    }
  }

  /** S25: the model's reasoning stream, shown in the task's card (throttled; cleared when the turn ends). */
  public onThinkingDelta(sessionId: string, delta: string): void {
    if (!this.activity.thinking(sessionId, delta)) return;
    if (this.thinkingTimer) return;
    this.thinkingTimer = setTimeout(() => {
      this.thinkingTimer = null;
      this.applyActivity();
      this.broadcastPetState();
    }, PET_THINKING_THROTTLE_MS);
  }

  private broadcastPetState(): void {
    const targets = [this.petWin, this.getMainWin()];
    for (const win of targets) {
      if (win && !win.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.PET_STATE_CHANGED, this.petState);
      }
    }
  }

  /**
   * While the agent drives the desktop, the focused window is the app being controlled (Notepad…),
   * so Esc must be global to reach the HUD.
   */
  private setEscapeShortcut(on: boolean): void {
    if (on) {
      if (this.escRegistered && globalShortcut.isRegistered('Escape')) return;
      this.escRegistered = globalShortcut.register('Escape', () => {
        void this.cancelActive();
      });
      if (!this.escRegistered) console.warn('[computer-use] Esc shortcut is taken by another app');
    } else if (this.escRegistered) {
      globalShortcut.unregister('Escape');
      this.escRegistered = false;
    }
  }

  private syncBannerWindow(immediate = false): void {
    const entries = [...this.activeComputerTools.values()];
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (entries.length === 0 && !immediate && this.bannerState.active) {
      this.hideTimer = setTimeout(() => {
        this.hideTimer = null;
        if (this.activeComputerTools.size === 0) this.syncBannerWindow(true);
      }, COMPUTER_CONTROL_HIDE_DELAY_MS);
      return;
    }
    if (entries.length > 0) {
      const latest = entries[entries.length - 1];
      this.bannerState = {
        active: true,
        sessionId: latest.sessionId,
        toolName: latest.toolName,
      };
      this.showOverlay('banner');
      this.setEscapeShortcut(true);
      this.getScreenFrames().show();
    } else {
      this.setEscapeShortcut(false);
      this.screenFrames?.hide();
      this.bannerState = {
        active: false,
        sessionId: null,
        toolName: null,
      };
      this.hideAndRelease('banner');
    }
    this.broadcastBannerState();
  }

  public onRunStart(sessionId: string, title: string): void {
    this.activeSessionId = sessionId;
    this.demoMode = false;
    this.activity.runStart(sessionId, title);
    this.applyActivity();
    this.petState = {
      ...this.petState,
      activityOpen: true,
      activeTaskId: sessionId,
      activeTaskTitle: title || 'Skein',
      activeDetail: 'Running · Thinking',
    };
    this.broadcastPetState();
  }

  public onToolStart(
    sessionId: string,
    title: string,
    toolId: string,
    toolName: string,
    isComputerControl: boolean,
    label?: string,
  ): void {
    this.activeSessionId = sessionId;
    this.activity.toolStart(sessionId, title, label || toolName);
    this.applyActivity();
    this.petState = {
      ...this.petState,
      activityOpen: true,
      activeTaskId: sessionId,
      activeTaskTitle: title || this.petState.activeTaskTitle,
      activeDetail: 'Running · Tool call',
    };
    this.broadcastPetState();

    if (isComputerControl) {
      this.activeComputerTools.set(toolId, { sessionId, toolName });
      this.syncBannerWindow();
    }
  }

  public onToolEnd(sessionId: string, toolId: string, isComputerControl: boolean): void {
    if (isComputerControl || this.activeComputerTools.has(toolId)) {
      this.activeComputerTools.delete(toolId);
      this.syncBannerWindow();
    }
    if (this.activeSessionId === sessionId && this.petState.phase === 'running') {
      this.petState = {
        ...this.petState,
        activeDetail: 'Running · Tool call',
      };
      this.broadcastPetState();
    }
  }

  public onApprovalWaiting(sessionId: string, waiting: boolean): void {
    this.activeSessionId = sessionId;
    this.activity.approval(sessionId, waiting);
    this.applyActivity();
    this.petState = {
      ...this.petState,
      activeDetail: waiting ? 'Waiting for approval' : 'Running · Tool call',
    };
    this.broadcastPetState();
  }

  public onRunEnd(sessionId: string, phase: 'idle' | 'failed' | 'stopped'): void {
    let removedAny = false;
    for (const [toolId, info] of this.activeComputerTools.entries()) {
      if (info.sessionId === sessionId) {
        this.activeComputerTools.delete(toolId);
        removedAny = true;
      }
    }
    if (removedAny || this.hideTimer) {
      this.syncBannerWindow(true);
    }

    this.activity.runEnd(sessionId, phase === 'failed' ? 'failed' : phase === 'stopped' ? 'stopped' : 'done');
    this.applyActivity();
    const stillActive = this.activity.hasActive();
    const primary = this.activity.primary();
    this.petState = {
      ...this.petState,
      activityOpen: this.demoMode || stillActive,
      ...(stillActive && primary
        ? { activeTaskId: primary.sessionId, activeTaskTitle: primary.title }
        : { activeDetail: phase === 'failed' ? 'Failed' : 'Ready' }),
    };
    this.broadcastPetState();
  }

  private getScreenFrames(): ScreenFramesManager {
    if (!this.screenFrames) this.screenFrames = createScreenFramesManager();
    return this.screenFrames;
  }

  public getScreenFramesState(): { visible: boolean; windows: number } {
    return {
      visible: this.screenFrames?.isVisible() ?? false,
      windows: this.screenFrames?.getWindowCount() ?? 0,
    };
  }

  public getBannerState(): ComputerUseBannerState {
    return { ...this.bannerState };
  }

  public async cancelActive(): Promise<boolean> {
    const entries = [...this.activeComputerTools.values()];
    const targetSessionId = entries[entries.length - 1]?.sessionId ?? this.activeSessionId;
    this.activeComputerTools.clear();
    this.syncBannerWindow(true);
    if (!targetSessionId) {
      return false;
    }
    return this.onAbortSession(targetSessionId);
  }

  public getPetState(): DesktopPetState {
    return { ...this.petState };
  }

  public setPetEnabled(enabled: boolean): DesktopPetState {
    const turningOn = enabled && !this.petState.enabled;
    if (turningOn) {
      this.activity.clearFinished();
    }
    this.petState = {
      ...this.petState,
      enabled,
      ...(turningOn
        ? {
            tasks: this.activity.tasks(),
            phase: this.activity.phase(),
          }
        : {}),
    };
    this.syncPetWindow();
    this.broadcastPetState();
    return this.getPetState();
  }

  public setPetSize(sizePercent: number): DesktopPetState {
    const clamped = Math.min(150, Math.max(50, Math.round(Number(sizePercent) || 100)));
    this.petState = { ...this.petState, sizePercent: clamped };
    this.syncPetWindow();
    this.broadcastPetState();
    return this.getPetState();
  }

  public setPetActivityWidth(width: number): DesktopPetState {
    const clamped = Math.min(480, Math.max(280, Math.round(Number(width) || 380)));
    if (clamped !== this.petState.activityWidth) {
      this.petState = { ...this.petState, activityWidth: clamped };
      this.broadcastPetState();
    }
    return this.getPetState();
  }

  /** S25/S22c-J: Qoduck or an installed Petdex pet id (`petdex:<slug>`). */
  public setActivePet(petId: string): DesktopPetState {
    const next = typeof petId === 'string' && (petId === 'qoduck' || petId.startsWith('petdex:')) ? petId : 'qoduck';
    if (this.petState.activePetId !== next) {
      this.petState = { ...this.petState, activePetId: next };
      this.broadcastPetState();
    }
    return this.getPetState();
  }

  public setDemoActivity(demo: {
    phase: PetPhase;
    title: string;
    detail: string;
    activityOpen?: boolean;
  }): DesktopPetState {
    const open = demo.activityOpen ?? demo.phase !== 'idle';
    this.demoMode = open;
    const demoTasks = open
      ? [
          {
            sessionId: 'demo-activity',
            title: demo.title || 'Skein',
            status: demo.phase === 'waiting' ? ('waiting' as const) : demo.phase === 'failed' ? ('failed' as const) : ('running' as const),
            detail: demo.detail || 'Running · Tool call',
            label: demo.detail.replace(/^Running\s*·\s*/i, '') || 'Tool call',
            thinking: '',
            startedAt: Date.now(),
          },
        ]
      : this.activity.tasks();
    this.petState = {
      ...this.petState,
      phase: demo.phase,
      activeTaskTitle: demo.title,
      activeDetail: demo.detail,
      activityOpen: open,
      tasks: demoTasks,
    };
    this.broadcastPetState();
    return this.getPetState();
  }

  public async captureShots(opts: { petOnly?: boolean } = {}): Promise<{ petShot: string; companionShot: string; petWindowShot?: string; petWindowError?: string }> {
    let bannerShot = '';
    const companionShot = '';
    let petWindowShot: string | undefined;
    let petWindowError: string | undefined;
    if (this.petWin && !this.petWin.isDestroyed()) {
      await this.whenLoaded(this.petWin);
      // A transparent, non-focusable window has no frame to copy while the session is locked (UnknownVizError):
      // retry a few frames, then report why instead of failing the whole capture.
      for (let attempt = 0; attempt < 5 && !petWindowShot; attempt += 1) {
        try {
          this.petWin.webContents.invalidate();
          await new Promise((r) => setTimeout(r, 150));
          const img = await this.petWin.webContents.capturePage();
          if (img.isEmpty()) throw new Error('empty frame');
          petWindowShot = this.resolveShotPath('S24-27-pet-window.png');
          fs.writeFileSync(petWindowShot, img.toPNG());
        } catch (err) {
          petWindowError = err instanceof Error ? err.message : String(err);
        }
      }
      if (petWindowShot) petWindowError = undefined;
    }
    if (opts.petOnly) return { petShot: '', companionShot, petWindowShot, petWindowError };

    if (this.bannerWin && !this.bannerWin.isDestroyed()) {
      await this.whenLoaded(this.bannerWin);
      const img = await this.bannerWin.webContents.capturePage();
      bannerShot = this.resolveShotPath('S16-05-computer-use-banner.png');
      fs.writeFileSync(bannerShot, img.toPNG());
    }

    return { petShot: bannerShot, companionShot, petWindowShot, petWindowError };
  }

  public closeAll(): void {
    if (this.activityTimer) clearTimeout(this.activityTimer);
    this.activityTimer = null;
    if (this.thinkingTimer) clearTimeout(this.thinkingTimer);
    this.thinkingTimer = null;
    if (this.pointerTimer) clearInterval(this.pointerTimer);
    this.pointerTimer = null;
    for (const t of this.releaseTimers.values()) clearTimeout(t);
    this.releaseTimers.clear();
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = null;
    this.activeComputerTools.clear();
    this.setEscapeShortcut(false);
    this.screenFrames?.destroyAll();
    if (this.bannerWin && !this.bannerWin.isDestroyed()) {
      this.bannerWin.destroy();
    }
    this.bannerWin = null;
    if (this.petWin && !this.petWin.isDestroyed()) this.petWin.destroy();
    this.petWin = null;
  }
}
