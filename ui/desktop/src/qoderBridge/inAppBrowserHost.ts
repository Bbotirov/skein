import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  dialog,
  nativeImage,
  session,
  shell,
  WebContentsView,
  type BrowserWindow,
  type NativeImage,
} from 'electron';
import type { AppSettings } from '../shared/settings';
import {
  BROWSER_BLANK_URL,
  BROWSER_MAX_TABS,
  BROWSER_PARTITION,
  isExternalAppScheme,
  sanitizeDownloadFilename,
  validateBrowserUrl,
  type BrowserActionResult,
  type BrowserAgentAction,
  type BrowserBounds,
  type BrowserEvent,
  type BrowserReadResult,
  type BrowserScreenshotResult,
  type BrowserSnapshotElement,
  type BrowserSnapshotResult,
  type BrowserStateSnapshot,
  type BrowserTabDto,
} from '../shared/inAppBrowser';
import { restrictPermissions, WEB_PAGE_PERMISSIONS } from '../utils/sessionPermissions';

interface TabRecord {
  id: string;
  view: WebContentsView | null;
  url: string;
  pendingUrl?: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  error: string | null;
  favicon?: string;
  createdAt: number;
  lastActiveAt: number;
  navGeneration: number;
  closed: boolean;
}

interface PersistedTabsFile {
  open: boolean;
  activeTabId: string | null;
  tabs: Array<{ id: string; url: string; title: string }>;
}

export interface InAppBrowserHostDeps {
  getMainWindow: () => BrowserWindow | null;
  getDataDir: () => string;
  getSettings: () => AppSettings;
  getActiveSessionContext: () => { sessionId: string | null; cwd: string | null };
  registerVisibleFile: (sessionId: string, filePath: string) => void;
  onStateChanged: (snapshot: BrowserStateSnapshot) => void;
  onEvent: (event: BrowserEvent) => void;
  confirmExternalScheme?: (url: string, scheme: string) => Promise<boolean>;
}

const STATE_EMIT_COALESCE_MS = 40;
const NAV_SETTLE_TIMEOUT_MS = 15_000;
const TABS_STATE_FILE = 'browser-tabs.json';

function parseKeyChord(raw: string): { keyCode: string; modifiers: Array<'shift' | 'control' | 'alt' | 'meta'> } {
  const parts = String(raw ?? '')
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  const modifiers: Array<'shift' | 'control' | 'alt' | 'meta'> = [];
  let keyToken = parts.pop() || 'Enter';
  for (const mod of parts) {
    const low = mod.toLowerCase();
    if (low === 'ctrl' || low === 'control') modifiers.push('control');
    else if (low === 'shift') modifiers.push('shift');
    else if (low === 'alt' || low === 'option') modifiers.push('alt');
    else if (low === 'meta' || low === 'cmd' || low === 'command') modifiers.push('meta');
  }
  const map: Record<string, string> = {
    enter: 'Return',
    return: 'Return',
    esc: 'Escape',
    escape: 'Escape',
    tab: 'Tab',
    space: 'Space',
    ' ': 'Space',
    backspace: 'Backspace',
    delete: 'Delete',
    del: 'Delete',
    arrowup: 'Up',
    up: 'Up',
    arrowdown: 'Down',
    down: 'Down',
    arrowleft: 'Left',
    left: 'Left',
    arrowright: 'Right',
    right: 'Right',
    home: 'Home',
    end: 'End',
    pageup: 'PageUp',
    pagedown: 'PageDown',
  };
  const keyCode = map[keyToken.toLowerCase()] ?? keyToken;
  return { keyCode, modifiers };
}

function uniqueFilePath(dir: string, filename: string): string {
  const ext = path.extname(filename);
  const stem = ext ? filename.slice(0, -ext.length) : filename;
  let candidate = path.join(dir, filename);
  let idx = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${stem} (${idx})${ext}`);
    idx += 1;
  }
  return candidate;
}

export class InAppBrowserHost {
  private tabs: TabRecord[] = [];
  private activeTabId: string | null = null;
  private open = false;
  private agentBusy = false;
  private lastAction: BrowserAgentAction | null = null;
  private takeoverActive = false;
  private inAgentAction = false;
  private lastBounds: BrowserBounds | null = null;
  private lastVisible = false;
  private attachedView: WebContentsView | null = null;
  private emitTimer: NodeJS.Timeout | null = null;
  private persistTimer: NodeJS.Timeout | null = null;
  private disposed = false;
  private downloadHandlerRegistered = false;
  private mainWindowResizeBound = new WeakSet<BrowserWindow>();
  private readonly browserSession: Electron.Session;

  private readonly onWillDownload = (event: Electron.Event, item: Electron.DownloadItem) => {
    const filename = sanitizeDownloadFilename(item.getFilename() || 'download.bin');
    const url = item.getURL() || '';
    const allowDownloads = Boolean(this.deps.getSettings().inAppBrowser?.allowDownloads);
    if (!allowDownloads) {
      event.preventDefault();
      try {
        item.cancel();
      } catch {
        // already prevented
      }
      this.deps.onEvent({ kind: 'download-blocked', filename, url });
      return;
    }

    const { sessionId, cwd } = this.deps.getActiveSessionContext();
    if (!cwd || !fs.existsSync(cwd)) {
      event.preventDefault();
      try {
        item.cancel();
      } catch {
        // already prevented
      }
      this.deps.onEvent({ kind: 'download-blocked', filename, url });
      return;
    }

    const downloadsDir = path.join(cwd, 'downloads');
    fs.mkdirSync(downloadsDir, { recursive: true });
    const targetPath = uniqueFilePath(downloadsDir, filename);
    item.setSavePath(targetPath);
    item.once('done', (_ev, state) => {
      if (state === 'completed') {
        if (sessionId) this.deps.registerVisibleFile(sessionId, targetPath);
        this.deps.onEvent({ kind: 'download-saved', filename: path.basename(targetPath), path: targetPath, url });
      }
    });
  };

  constructor(private readonly deps: InAppBrowserHostDeps) {
    this.browserSession = session.fromPartition(BROWSER_PARTITION);
    restrictPermissions(this.browserSession, WEB_PAGE_PERMISSIONS);
    this.ensureDownloadGuard();
    this.restorePersistedTabs();
  }

  private ensureDownloadGuard(): void {
    if (this.downloadHandlerRegistered) return;
    this.downloadHandlerRegistered = true;
    this.browserSession.on('will-download', this.onWillDownload);
  }

  private tabsFilePath(): string {
    return path.join(this.deps.getDataDir(), TABS_STATE_FILE);
  }

  private persistTabsSoon(): void {
    if (this.disposed) return;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.persistTabsNow();
    }, 150);
  }

  private persistTabsNow(): void {
    try {
      const dir = this.deps.getDataDir();
      fs.mkdirSync(dir, { recursive: true });
      const payload: PersistedTabsFile = {
        open: this.open,
        activeTabId: this.activeTabId,
        tabs: this.tabs
          .filter((t) => !t.closed && (t.url === BROWSER_BLANK_URL || /^https?:\/\//i.test(t.url)))
          .slice(-BROWSER_MAX_TABS)
          .map((t) => ({ id: t.id, url: t.url, title: t.title })),
      };
      if (payload.activeTabId && !payload.tabs.some((t) => t.id === payload.activeTabId)) {
        payload.activeTabId = payload.tabs[payload.tabs.length - 1]?.id ?? null;
      }
      fs.writeFileSync(this.tabsFilePath(), JSON.stringify(payload, null, 2), 'utf8');
    } catch {
      // persistence failure must not break browser actions
    }
  }

  private restorePersistedTabs(): void {
    try {
      const file = this.tabsFilePath();
      if (!fs.existsSync(file)) return;
      const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<PersistedTabsFile>;
      if (!Array.isArray(raw.tabs) || raw.tabs.length === 0) return;
      const now = Date.now();
      for (const item of raw.tabs.slice(-BROWSER_MAX_TABS)) {
        if (!item || typeof item.url !== 'string') continue;
        const v = validateBrowserUrl(item.url, { allowBlank: true });
        if (!v.ok) continue;
        const isBlank = v.url === BROWSER_BLANK_URL;
        this.tabs.push({
          id: typeof item.id === 'string' && item.id ? item.id : `tab-${crypto.randomUUID().slice(0, 8)}`,
          view: null,
          url: v.url,
          pendingUrl: isBlank ? undefined : v.url,
          title: typeof item.title === 'string' && item.title ? item.title : isBlank ? 'New tab' : v.url,
          loading: false,
          canGoBack: false,
          canGoForward: false,
          error: null,
          createdAt: now,
          lastActiveAt: now,
          navGeneration: 0,
          closed: false,
        });
      }
      if (this.tabs.length > 0) {
        const match = raw.activeTabId ? this.tabs.find((t) => t.id === raw.activeTabId) : null;
        this.activeTabId = (match ?? this.tabs[this.tabs.length - 1]).id;
        this.open = Boolean(raw.open);
      }
    } catch {
      // ignore corrupted persisted state
    }
  }

  public getSnapshot(): BrowserStateSnapshot {
    const s = this.deps.getSettings().inAppBrowser;
    return {
      open: this.open,
      tabs: this.tabs.filter((t) => !t.closed).map((t) => this.toTabDto(t)),
      activeTabId: this.activeTabId,
      agentBusy: this.agentBusy,
      lastAction: this.lastAction,
      takeoverActive: this.takeoverActive,
      allowAgent: s?.allowAgent !== false,
      useForLinks: s?.useForTerminalLinks !== false,
      allowDownloads: Boolean(s?.allowDownloads),
    };
  }

  private toTabDto(tab: TabRecord): BrowserTabDto {
    return {
      id: tab.id,
      url: tab.url,
      title: tab.title,
      loading: tab.loading,
      canGoBack: tab.canGoBack,
      canGoForward: tab.canGoForward,
      error: tab.error,
      ...(tab.favicon ? { favicon: tab.favicon } : {}),
      createdAt: tab.createdAt,
      lastActiveAt: tab.lastActiveAt,
    };
  }

  private scheduleStateEmit(immediate = false): void {
    if (this.disposed) return;
    if (immediate) {
      if (this.emitTimer) {
        clearTimeout(this.emitTimer);
        this.emitTimer = null;
      }
      this.deps.onStateChanged(this.getSnapshot());
      return;
    }
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      if (!this.disposed) this.deps.onStateChanged(this.getSnapshot());
    }, STATE_EMIT_COALESCE_MS);
  }

  private async confirmExternalNavigation(url: string, scheme: string): Promise<boolean> {
    if (this.deps.confirmExternalScheme) {
      const ok = await this.deps.confirmExternalScheme(url, scheme);
      this.deps.onEvent({ kind: 'external-scheme', url, scheme, confirmed: ok });
      return ok;
    }
    const win = this.deps.getMainWindow();
    const opts: Electron.MessageBoxOptions = {
      type: 'question',
      buttons: ['Open externally', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      title: 'Open external link',
      message: `Open ${scheme}: link in external application?`,
      detail: url,
    };
    const res = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
    const confirmed = res.response === 0;
    this.deps.onEvent({ kind: 'external-scheme', url, scheme, confirmed });
    return confirmed;
  }

  private createViewForTab(tab: TabRecord): WebContentsView {
    const view = new WebContentsView({
      webPreferences: {
        partition: BROWSER_PARTITION,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        devTools: !app.isPackaged,
        webSecurity: true,
        allowRunningInsecureContent: false,
      },
    });
    view.setBackgroundColor('#ffffff');

    const wc = view.webContents;

    if (app.isPackaged) {
      wc.on('devtools-opened', () => {
        wc.closeDevTools();
      });
    }

    wc.on('before-input-event', (event, input) => {
      if (app.isPackaged && input.type === 'keyDown') {
        const key = (input.key || '').toLowerCase();
        const ctrlShift = (input.control || input.meta) && input.shift;
        if (key === 'f12' || (ctrlShift && (key === 'i' || key === 'j' || key === 'c'))) {
          event.preventDefault();
          return;
        }
      }
      if (!this.inAgentAction && (input.type === 'mouseDown' || input.type === 'keyDown')) {
        if (!this.takeoverActive) {
          this.takeoverActive = true;
          this.scheduleStateEmit();
        }
      }
    });

    wc.on('input-event', (_event, inputEvent) => {
      if (this.inAgentAction) return;
      if (inputEvent.type === 'mouseDown' || inputEvent.type === 'keyDown' || inputEvent.type === 'rawKeyDown') {
        if (!this.takeoverActive) {
          this.takeoverActive = true;
          this.scheduleStateEmit();
        }
      }
    });

    wc.setWindowOpenHandler(({ url }) => {
      const extScheme = isExternalAppScheme(url);
      if (extScheme) {
        void this.confirmExternalNavigation(url, extScheme).then((ok) => {
          if (ok) void shell.openExternal(url);
        });
        return { action: 'deny' };
      }
      const checked = validateBrowserUrl(url);
      if (checked.ok) {
        void this.newTab(checked.url).catch(() => undefined);
      } else {
        this.deps.onEvent({ kind: 'navigation-blocked', url, reason: checked.error });
      }
      return { action: 'deny' };
    });

    wc.on('will-navigate', (event, url) => {
      const extScheme = isExternalAppScheme(url);
      if (extScheme) {
        event.preventDefault();
        void this.confirmExternalNavigation(url, extScheme).then((ok) => {
          if (ok) void shell.openExternal(url);
        });
        return;
      }
      const checked = validateBrowserUrl(url, { allowBlank: true });
      if (!checked.ok) {
        event.preventDefault();
        this.deps.onEvent({ kind: 'navigation-blocked', url, reason: checked.error });
      }
    });

    const syncHistoryFlags = () => {
      if (tab.closed || wc.isDestroyed()) return;
      tab.canGoBack = wc.navigationHistory.canGoBack();
      tab.canGoForward = wc.navigationHistory.canGoForward();
    };

    wc.on('did-start-loading', () => {
      if (tab.closed) return;
      tab.loading = true;
      tab.error = null;
      syncHistoryFlags();
      this.scheduleStateEmit();
      this.syncAttachment();
    });

    wc.on('did-stop-loading', () => {
      if (tab.closed) return;
      tab.loading = false;
      const current = wc.getURL();
      if (current) tab.url = current;
      const title = wc.getTitle();
      if (title) tab.title = title;
      syncHistoryFlags();
      this.scheduleStateEmit();
      this.persistTabsSoon();
      this.syncAttachment();
    });

    wc.on('did-navigate', (_ev, url) => {
      if (tab.closed) return;
      tab.url = url;
      tab.error = null;
      tab.navGeneration += 1;
      syncHistoryFlags();
      this.scheduleStateEmit();
      this.persistTabsSoon();
      this.syncAttachment();
    });

    wc.on('did-navigate-in-page', (_ev, url) => {
      if (tab.closed) return;
      tab.url = url;
      syncHistoryFlags();
      this.scheduleStateEmit();
      this.persistTabsSoon();
    });

    wc.on('page-title-updated', (_ev, title) => {
      if (tab.closed) return;
      if (title) {
        tab.title = title;
        this.scheduleStateEmit();
        this.persistTabsSoon();
      }
    });

    wc.on('page-favicon-updated', (_ev, favicons) => {
      if (tab.closed) return;
      if (Array.isArray(favicons) && favicons.length > 0) {
        tab.favicon = favicons[0];
        this.scheduleStateEmit();
      }
    });

    wc.on('did-fail-load', (_ev, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (tab.closed || !isMainFrame) return;
      // ERR_ABORTED (-3) happens normally on redirects or quick re-navigations.
      if (errorCode === -3) return;
      tab.loading = false;
      tab.error = `${errorDescription || 'Failed to load page'} (${errorCode})${validatedURL ? ` — ${validatedURL}` : ''}`;
      syncHistoryFlags();
      this.scheduleStateEmit();
      this.syncAttachment();
    });

    wc.on('render-process-gone', (_ev, details) => {
      if (tab.closed) return;
      tab.loading = false;
      tab.error = `Browser page process stopped (${details.reason}). Click Reload to retry.`;
      this.scheduleStateEmit();
      this.syncAttachment();
    });

    tab.view = view;
    return view;
  }

  private ensureTabView(tab: TabRecord): WebContentsView {
    if (tab.closed) {
      throw new Error('Browser tab is closed.');
    }
    if (tab.view && !tab.view.webContents.isDestroyed()) {
      return tab.view;
    }
    const view = this.createViewForTab(tab);
    if (tab.pendingUrl) {
      const target = tab.pendingUrl;
      tab.pendingUrl = undefined;
      void view.webContents.loadURL(target).catch(() => undefined);
    }
    return view;
  }

  private getTab(tabId?: string): TabRecord {
    const id = tabId || this.activeTabId;
    if (!id) {
      throw new Error('No open browser tab. Call browser_navigate first.');
    }
    const tab = this.tabs.find((t) => t.id === id && !t.closed);
    if (!tab) {
      throw new Error(`Browser tab "${id}" is closed or does not exist.`);
    }
    return tab;
  }

  private ensureActiveOrNewTab(): TabRecord {
    if (this.activeTabId) {
      const existing = this.tabs.find((t) => t.id === this.activeTabId && !t.closed);
      if (existing) return existing;
    }
    if (this.tabs.length > 0) {
      const last = this.tabs[this.tabs.length - 1];
      this.activeTabId = last.id;
      return last;
    }
    return this.createTabRecord(BROWSER_BLANK_URL, 'New tab');
  }

  private createTabRecord(url: string, title: string): TabRecord {
    while (this.tabs.length >= BROWSER_MAX_TABS) {
      // Evict the oldest inactive tab first, or oldest tab if needed.
      const candidates = this.tabs
        .filter((t) => t.id !== this.activeTabId)
        .sort((a, b) => a.lastActiveAt - b.lastActiveAt);
      const victim = candidates[0] ?? this.tabs[0];
      if (!victim) break;
      this.destroyTabRecord(victim);
    }

    const now = Date.now();
    const tab: TabRecord = {
      id: `tab-${crypto.randomUUID().slice(0, 8)}`,
      view: null,
      url,
      title,
      loading: false,
      canGoBack: false,
      canGoForward: false,
      error: null,
      createdAt: now,
      lastActiveAt: now,
      navGeneration: 0,
      closed: false,
    };
    this.tabs.push(tab);
    this.activeTabId = tab.id;
    return tab;
  }

  private destroyTabRecord(tab: TabRecord): void {
    tab.closed = true;
    this.tabs = this.tabs.filter((t) => t.id !== tab.id);
    if (tab.view) {
      const win = this.deps.getMainWindow();
      if (win && !win.isDestroyed()) {
        try {
          win.contentView.removeChildView(tab.view);
        } catch {
          // ignore if not attached
        }
      }
      if (this.attachedView === tab.view) {
        this.attachedView = null;
      }
      try {
        if (!tab.view.webContents.isDestroyed()) {
          tab.view.webContents.close();
        }
      } catch {
        // ignore
      }
      tab.view = null;
    }
  }

  private detachActiveView(): void {
    const win = this.deps.getMainWindow();
    if (win && !win.isDestroyed() && this.attachedView) {
      try {
        win.contentView.removeChildView(this.attachedView);
      } catch {
        // ignore
      }
    }
    this.attachedView = null;
  }

  private syncAttachment(): void {
    const win = this.deps.getMainWindow();
    if (!win || win.isDestroyed()) {
      this.attachedView = null;
      return;
    }
    if (!this.mainWindowResizeBound.has(win)) {
      this.mainWindowResizeBound.add(win);
      win.on('resize', () => this.syncAttachment());
      win.on('closed', () => {
        this.attachedView = null;
      });
    }

    const active = this.activeTabId ? this.tabs.find((t) => t.id === this.activeTabId && !t.closed) : undefined;
    const shouldShow =
      this.open &&
      this.lastVisible &&
      Boolean(this.lastBounds && this.lastBounds.width >= 20 && this.lastBounds.height >= 20) &&
      Boolean(active) &&
      active!.url !== BROWSER_BLANK_URL &&
      !active!.error;

    if (!shouldShow || !active || !this.lastBounds) {
      this.detachActiveView();
      return;
    }

    const view = this.ensureTabView(active);
    if (this.attachedView && this.attachedView !== view) {
      try {
        win.contentView.removeChildView(this.attachedView);
      } catch {
        // ignore
      }
      this.attachedView = null;
    }
    if (this.attachedView !== view) {
      win.contentView.addChildView(view);
      this.attachedView = view;
    }
    view.setBounds({
      x: Math.round(this.lastBounds.x),
      y: Math.round(this.lastBounds.y),
      width: Math.round(this.lastBounds.width),
      height: Math.round(this.lastBounds.height),
    });
  }

  public setBounds(bounds: BrowserBounds | null, visible: boolean): void {
    this.lastBounds = bounds;
    this.lastVisible = visible;
    this.syncAttachment();
  }

  public async compositeIntoWindowImage(winImg: NativeImage): Promise<NativeImage> {
    try {
      const win = this.deps.getMainWindow();
      const active = this.activeTabId ? this.tabs.find((t) => t.id === this.activeTabId && !t.closed) : undefined;
      if (
        !win ||
        win.isDestroyed() ||
        !this.open ||
        !this.lastVisible ||
        !this.lastBounds ||
        !this.attachedView ||
        !active ||
        active.url === BROWSER_BLANK_URL ||
        active.error ||
        !active.view ||
        active.view.webContents.isDestroyed()
      ) {
        return winImg;
      }

      const [cw, ch] = win.getContentSize();
      const winSize = winImg.getSize();
      if (cw <= 0 || ch <= 0 || winSize.width <= 0 || winSize.height <= 0) return winImg;
      const sx = winSize.width / cw;
      const sy = winSize.height / ch;

      const viewImg = await active.view.webContents.capturePage();
      const destX = Math.max(0, Math.round(this.lastBounds.x * sx));
      const destY = Math.max(0, Math.round(this.lastBounds.y * sy));
      const maxW = winSize.width - destX;
      const maxH = winSize.height - destY;
      if (maxW <= 0 || maxH <= 0) return winImg;

      const viewSize = viewImg.getSize();
      if (viewSize.width <= 0 || viewSize.height <= 0) return winImg;

      const winBuf = Buffer.from(winImg.toBitmap());
      const viewBuf = viewImg.toBitmap();
      const totalPixels = Math.floor(viewBuf.length / 4);
      const declaredPixels = viewSize.width * viewSize.height;
      const bufScale = declaredPixels > 0 && totalPixels !== declaredPixels ? Math.sqrt(totalPixels / declaredPixels) : 1;
      const viewPixelW = Math.round(viewSize.width * bufScale);
      const viewPixelH = Math.round(viewSize.height * bufScale);
      const targetW = Math.min(Math.round(this.lastBounds.width * sx) + 2, maxW);
      const targetH = Math.min(Math.round(this.lastBounds.height * sy) + 2, maxH);
      const copyW = Math.min(viewPixelW, targetW);
      const copyH = Math.min(viewPixelH, targetH);
      const winStride = winSize.width * 4;
      const viewStride = viewPixelW * 4;
      for (let row = 0; row < copyH; row += 1) {
        const srcStart = row * viewStride;
        const dstStart = (destY + row) * winStride + destX * 4;
        if (srcStart + copyW * 4 <= viewBuf.length && dstStart + copyW * 4 <= winBuf.length) {
          viewBuf.copy(winBuf, dstStart, srcStart, srcStart + copyW * 4);
        }
      }

      return nativeImage.createFromBitmap(winBuf, {
        width: winSize.width,
        height: winSize.height,
        scaleFactor: sx,
      });
    } catch {
      return winImg;
    }
  }

  public async openPanel(url?: string): Promise<{ ok: boolean; error?: string; snapshot: BrowserStateSnapshot }> {
    this.open = true;
    if (url && url.trim()) {
      return this.navigate(url, undefined, { normalizeAddressBar: true });
    }
    const tab = this.ensureActiveOrNewTab();
    tab.lastActiveAt = Date.now();
    if (tab.pendingUrl) {
      this.ensureTabView(tab);
    }
    this.syncAttachment();
    this.scheduleStateEmit(true);
    this.persistTabsSoon();
    return { ok: true, snapshot: this.getSnapshot() };
  }

  public closePanel(): BrowserStateSnapshot {
    this.open = false;
    this.detachActiveView();
    this.scheduleStateEmit(true);
    this.persistTabsSoon();
    return this.getSnapshot();
  }

  public async newTab(
    url?: string,
    opts: { fromAgent?: boolean } = {},
  ): Promise<{ ok: boolean; error?: string; tabId?: string; snapshot: BrowserStateSnapshot }> {
    this.open = true;
    if (url && url.trim()) {
      const checked = validateBrowserUrl(url, { normalizeAddressBar: !opts.fromAgent });
      if (!checked.ok) {
        if (checked.code === 'external-scheme' && checked.scheme) {
          const ok = await this.confirmExternalNavigation(url, checked.scheme);
          if (ok) void shell.openExternal(url);
        } else {
          this.deps.onEvent({ kind: 'navigation-blocked', url, reason: checked.error });
        }
        return { ok: false, error: checked.error, snapshot: this.getSnapshot() };
      }
      const tab = this.createTabRecord(checked.url, checked.url);
      this.ensureTabView(tab);
      const navRes = await this.loadTabUrl(tab, checked.url, opts);
      return { ...navRes, tabId: tab.id };
    }
    const tab = this.createTabRecord(BROWSER_BLANK_URL, 'New tab');
    this.syncAttachment();
    this.scheduleStateEmit(true);
    this.persistTabsSoon();
    return { ok: true, tabId: tab.id, snapshot: this.getSnapshot() };
  }

  public switchTab(tabId: string): BrowserStateSnapshot {
    const tab = this.getTab(tabId);
    this.activeTabId = tab.id;
    tab.lastActiveAt = Date.now();
    this.open = true;
    if (tab.pendingUrl) {
      this.ensureTabView(tab);
    }
    this.syncAttachment();
    this.scheduleStateEmit(true);
    this.persistTabsSoon();
    return this.getSnapshot();
  }

  public closeTab(tabId: string): BrowserStateSnapshot {
    const tab = this.tabs.find((t) => t.id === tabId && !t.closed);
    if (!tab) return this.getSnapshot();
    const wasActive = this.activeTabId === tab.id;
    this.destroyTabRecord(tab);
    if (this.tabs.length === 0) {
      this.activeTabId = null;
      this.open = false;
    } else if (wasActive) {
      const next = this.tabs[this.tabs.length - 1];
      this.activeTabId = next.id;
      next.lastActiveAt = Date.now();
    }
    this.syncAttachment();
    this.scheduleStateEmit(true);
    this.persistTabsSoon();
    return this.getSnapshot();
  }

  public closeOtherTabs(keepTabId: string): BrowserStateSnapshot {
    const keep = this.tabs.find((t) => t.id === keepTabId && !t.closed);
    if (!keep) return this.getSnapshot();
    for (const t of [...this.tabs]) {
      if (t.id !== keepTabId) this.destroyTabRecord(t);
    }
    this.activeTabId = keep.id;
    this.syncAttachment();
    this.scheduleStateEmit(true);
    this.persistTabsSoon();
    return this.getSnapshot();
  }

  private async loadTabUrl(
    tab: TabRecord,
    targetUrl: string,
    opts: { fromAgent?: boolean } = {},
  ): Promise<{ ok: boolean; error?: string; snapshot: BrowserStateSnapshot }> {
    const view = this.ensureTabView(tab);
    const wc = view.webContents;
    tab.url = targetUrl;
    tab.error = null;
    tab.loading = true;
    tab.lastActiveAt = Date.now();
    if (opts.fromAgent) {
      this.takeoverActive = false;
      this.agentBusy = true;
      this.lastAction = { tool: 'navigate', summary: targetUrl, at: Date.now() };
      this.deps.onEvent({ kind: 'agent-action', tool: 'navigate', summary: targetUrl, tabId: tab.id, url: targetUrl });
    }
    this.syncAttachment();
    this.scheduleStateEmit(true);

    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = (err?: Error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          wc.removeListener('did-finish-load', onFinish);
          wc.removeListener('did-fail-load', onFail);
          if (err) reject(err);
          else resolve();
        };
        const onFinish = () => finish();
        const onFail = (_ev: Electron.Event, code: number, desc: string, _failedUrl: string, isMainFrame: boolean) => {
          if (!isMainFrame || code === -3) return;
          finish(new Error(`${desc || 'Failed to load page'} (${code})`));
        };
        const timer = setTimeout(() => finish(), NAV_SETTLE_TIMEOUT_MS);
        wc.on('did-finish-load', onFinish);
        wc.on('did-fail-load', onFail);
        void wc.loadURL(targetUrl).catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          // ERR_ABORTED (-3) can happen on fast redirects
          if (/ERR_ABORTED|-3/i.test(msg)) return;
          finish(new Error(msg));
        });
      });

      if (!tab.closed && !wc.isDestroyed()) {
        tab.loading = false;
        tab.url = wc.getURL() || targetUrl;
        tab.title = wc.getTitle() || tab.url;
        tab.canGoBack = wc.navigationHistory.canGoBack();
        tab.canGoForward = wc.navigationHistory.canGoForward();
      }
      this.syncAttachment();
      this.scheduleStateEmit(true);
      this.persistTabsSoon();
      return { ok: true, snapshot: this.getSnapshot() };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      tab.loading = false;
      tab.error = msg;
      this.syncAttachment();
      this.scheduleStateEmit(true);
      return { ok: false, error: msg, snapshot: this.getSnapshot() };
    } finally {
      if (opts.fromAgent) {
        this.agentBusy = false;
        this.scheduleStateEmit();
      }
    }
  }

  public async navigate(
    rawUrl: string,
    tabId?: string,
    opts: { fromAgent?: boolean; normalizeAddressBar?: boolean } = {},
  ): Promise<{ ok: boolean; error?: string; snapshot: BrowserStateSnapshot }> {
    const extScheme = isExternalAppScheme(rawUrl);
    if (extScheme) {
      const confirmed = await this.confirmExternalNavigation(rawUrl.trim(), extScheme);
      if (confirmed) void shell.openExternal(rawUrl.trim());
      return {
        ok: false,
        error: `External link (${extScheme}:) requires opening outside the built-in browser.`,
        snapshot: this.getSnapshot(),
      };
    }

    const checked = validateBrowserUrl(rawUrl, {
      normalizeAddressBar: opts.normalizeAddressBar ?? !opts.fromAgent,
    });
    if (!checked.ok) {
      this.deps.onEvent({ kind: 'navigation-blocked', url: rawUrl, reason: checked.error });
      return { ok: false, error: checked.error, snapshot: this.getSnapshot() };
    }

    this.open = true;
    const tab = tabId ? this.getTab(tabId) : this.ensureActiveOrNewTab();
    this.activeTabId = tab.id;
    return this.loadTabUrl(tab, checked.url, opts);
  }

  public async back(tabId?: string, opts: { fromAgent?: boolean } = {}): Promise<BrowserStateSnapshot> {
    const tab = this.getTab(tabId);
    const view = this.ensureTabView(tab);
    if (opts.fromAgent) {
      this.lastAction = { tool: 'back', summary: tab.url, at: Date.now() };
      this.deps.onEvent({ kind: 'agent-action', tool: 'back', summary: tab.url, tabId: tab.id, url: tab.url });
    }
    if (view.webContents.navigationHistory.canGoBack()) {
      view.webContents.navigationHistory.goBack();
      await this.waitShortLoad(view.webContents);
    }
    this.scheduleStateEmit(true);
    return this.getSnapshot();
  }

  public async forward(tabId?: string, opts: { fromAgent?: boolean } = {}): Promise<BrowserStateSnapshot> {
    const tab = this.getTab(tabId);
    const view = this.ensureTabView(tab);
    if (opts.fromAgent) {
      this.lastAction = { tool: 'forward', summary: tab.url, at: Date.now() };
      this.deps.onEvent({ kind: 'agent-action', tool: 'forward', summary: tab.url, tabId: tab.id, url: tab.url });
    }
    if (view.webContents.navigationHistory.canGoForward()) {
      view.webContents.navigationHistory.goForward();
      await this.waitShortLoad(view.webContents);
    }
    this.scheduleStateEmit(true);
    return this.getSnapshot();
  }

  public async reload(tabId?: string, opts: { fromAgent?: boolean } = {}): Promise<BrowserStateSnapshot> {
    const tab = this.getTab(tabId);
    const view = this.ensureTabView(tab);
    if (opts.fromAgent) {
      this.lastAction = { tool: 'reload', summary: tab.url, at: Date.now() };
      this.deps.onEvent({ kind: 'agent-action', tool: 'reload', summary: tab.url, tabId: tab.id, url: tab.url });
    }
    if (tab.url !== BROWSER_BLANK_URL) {
      tab.error = null;
      view.webContents.reload();
      await this.waitShortLoad(view.webContents);
    }
    this.scheduleStateEmit(true);
    return this.getSnapshot();
  }

  private async waitShortLoad(wc: Electron.WebContents): Promise<void> {
    if (wc.isDestroyed()) return;
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(t);
        wc.removeListener('did-stop-loading', finish);
        resolve();
      };
      const t = setTimeout(finish, 2500);
      wc.on('did-stop-loading', finish);
    });
  }

  private requireLoadedView(tabId?: string): { tab: TabRecord; view: WebContentsView } {
    const tab = this.getTab(tabId);
    if (tab.url === BROWSER_BLANK_URL) {
      throw new Error('No page is loaded in this tab yet. Call browser_navigate first.');
    }
    const view = this.ensureTabView(tab);
    if (view.webContents.isDestroyed()) {
      throw new Error('Browser page is closed or destroyed.');
    }
    return { tab, view };
  }

  public async snapshot(tabId?: string): Promise<BrowserSnapshotResult> {
    const { tab, view } = this.requireLoadedView(tabId);
    const generation = tab.navGeneration;
    this.agentBusy = true;
    this.lastAction = { tool: 'snapshot', summary: tab.url, at: Date.now() };
    this.scheduleStateEmit();

    try {
      const data = (await view.webContents.executeJavaScript(
        `(() => {
          const gen = ${JSON.stringify(generation)};
          const reuse = window.__skeinSnapGen === gen;
          if (!reuse) {
            document.querySelectorAll('[data-skein-ref]').forEach((el) => el.removeAttribute('data-skein-ref'));
            window.__skeinSnapGen = gen;
          }
          const isVisible = (el) => {
            const st = getComputedStyle(el);
            if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          };
          const selectors = 'a[href],button,input:not([type="hidden"]),textarea,select,[role="button"],[role="link"],[role="textbox"],[role="checkbox"],[role="radio"],[role="tab"],[role="menuitem"],[onclick],[tabindex]:not([tabindex="-1"])';
          const nodes = Array.from(document.querySelectorAll(selectors)).filter(isVisible).slice(0, 150);
          let nextIdx = 1;
          for (const n of nodes) {
            const existing = n.getAttribute('data-skein-ref');
            if (reuse && existing && /^e\\d+$/.test(existing)) {
              nextIdx = Math.max(nextIdx, Number(existing.slice(1)) + 1);
            }
          }
          const elements = nodes.map((el) => {
            let ref = reuse ? el.getAttribute('data-skein-ref') : null;
            if (!ref) {
              ref = 'e' + (nextIdx++);
              el.setAttribute('data-skein-ref', ref);
            }
            const tag = el.tagName.toLowerCase();
            const role = el.getAttribute('role') || (tag === 'a' ? 'link' : tag === 'button' ? 'button' : tag === 'input' ? (el.getAttribute('type') || 'textbox') : tag);
            const aria = el.getAttribute('aria-label') || el.getAttribute('title') || '';
            const text = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 120);
            const item = { ref, tag, role, name: aria || text, text };
            if (tag === 'input' || tag === 'textarea' || tag === 'select') {
              item.type = el.getAttribute('type') || tag;
              if (typeof el.value === 'string') item.value = el.value.slice(0, 120);
              if (el.placeholder) item.placeholder = String(el.placeholder).slice(0, 80);
              if (typeof el.checked === 'boolean') item.checked = el.checked;
            }
            if (el.disabled) item.disabled = true;
            if (tag === 'a' && el.href) item.href = String(el.href).slice(0, 200);
            return item;
          });
          const textPreview = (document.body?.innerText || '').replace(/\\n{3,}/g, '\\n\\n').trim().slice(0, 4000);
          return { title: document.title || '', url: location.href, elements, textPreview };
        })()`,
        true,
      )) as { title: string; url: string; elements: BrowserSnapshotElement[]; textPreview: string };

      return {
        tabId: tab.id,
        url: data.url || tab.url,
        title: data.title || tab.title,
        generation,
        elements: data.elements || [],
        textPreview: data.textPreview || '',
      };
    } finally {
      this.agentBusy = false;
      this.scheduleStateEmit();
    }
  }

  public async read(format: 'text' | 'markdown' = 'text', tabId?: string): Promise<BrowserReadResult> {
    const { tab, view } = this.requireLoadedView(tabId);
    this.agentBusy = true;
    this.lastAction = { tool: 'read', summary: `${format} · ${tab.url}`, at: Date.now() };
    this.scheduleStateEmit();

    try {
      const res = (await view.webContents.executeJavaScript(
        `(() => {
          const fmt = ${JSON.stringify(format)};
          const title = document.title || '';
          const url = location.href;
          if (fmt !== 'markdown') {
            return { title, url, content: (document.body?.innerText || '').trim().slice(0, 40000) };
          }
          const lines = [];
          if (title) lines.push('# ' + title, '');
          const walk = (root) => {
            for (const el of root.children) {
              const tag = el.tagName.toLowerCase();
              const txt = (el.innerText || '').replace(/\\s+/g, ' ').trim();
              if (!txt) continue;
              if (/^h[1-6]$/.test(tag)) {
                lines.push('#'.repeat(Number(tag[1])) + ' ' + txt, '');
              } else if (tag === 'pre') {
                lines.push('\`\`\`', (el.textContent || '').trim(), '\`\`\`', '');
              } else if (tag === 'ul' || tag === 'ol') {
                for (const li of el.querySelectorAll(':scope > li')) {
                  const lt = (li.innerText || '').replace(/\\s+/g, ' ').trim();
                  if (lt) lines.push('- ' + lt);
                }
                lines.push('');
              } else if (tag === 'a' && el.href) {
                lines.push('[' + txt + '](' + el.href + ')');
              } else if (tag === 'p' || tag === 'blockquote' || tag === 'section' || tag === 'article' || tag === 'main' || tag === 'div') {
                if (el.children.length === 0) lines.push(txt, '');
                else walk(el);
              }
            }
          };
          if (document.body) walk(document.body);
          const md = lines.join('\\n').trim() || (document.body?.innerText || '').trim();
          return { title, url, content: md.slice(0, 40000) };
        })()`,
        true,
      )) as { title: string; url: string; content: string };

      return {
        tabId: tab.id,
        url: res.url || tab.url,
        title: res.title || tab.title,
        format,
        content: res.content || '',
      };
    } finally {
      this.agentBusy = false;
      this.scheduleStateEmit();
    }
  }

  public async click(
    target: { ref?: string; selector?: string; text?: string },
    tabId?: string,
  ): Promise<BrowserActionResult> {
    const { tab, view } = this.requireLoadedView(tabId);
    const label = target.ref || target.selector || target.text || 'element';
    this.agentBusy = true;
    this.lastAction = { tool: 'click', summary: label, at: Date.now() };
    this.deps.onEvent({ kind: 'agent-action', tool: 'click', summary: label, tabId: tab.id, url: tab.url });
    this.scheduleStateEmit();

    try {
      const located = (await view.webContents.executeJavaScript(
        `(() => {
          const ref = ${JSON.stringify(target.ref ?? null)};
          const sel = ${JSON.stringify(target.selector ?? null)};
          const txt = ${JSON.stringify(target.text ?? null)};
          let el = null;
          if (ref) el = document.querySelector('[data-skein-ref="' + CSS.escape(ref) + '"]');
          if (!el && sel) el = document.querySelector(sel);
          if (!el && txt) {
            const needle = txt.trim().toLowerCase();
            const cands = Array.from(document.querySelectorAll('a,button,[role="button"],[role="link"],input[type="submit"],input[type="button"],label,[onclick]'));
            el = cands.find((c) => ((c.innerText || c.textContent || c.getAttribute('aria-label') || c.value || '').trim().toLowerCase() === needle))
              || cands.find((c) => ((c.innerText || c.textContent || c.getAttribute('aria-label') || c.value || '').trim().toLowerCase().includes(needle)));
          }
          if (!el) return { found: false };
          if (el.disabled) return { found: true, disabled: true };
          el.scrollIntoView({ block: 'center', inline: 'center' });
          const prevOutline = el.style.outline;
          const prevOffset = el.style.outlineOffset;
          el.style.outline = '2px solid #73cd94';
          el.style.outlineOffset = '2px';
          setTimeout(() => { el.style.outline = prevOutline; el.style.outlineOffset = prevOffset; }, 900);
          const r = el.getBoundingClientRect();
          const label = (el.innerText || el.textContent || el.getAttribute('aria-label') || el.tagName).replace(/\\s+/g, ' ').trim().slice(0, 80);
          const cx = Math.round(r.left + r.width / 2);
          const cy = Math.round(r.top + r.height / 2);
          if (r.width <= 0 || r.height <= 0 || cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight) {
            el.click();
            return { found: true, clickedViaDom: true, label };
          }
          return { found: true, clickedViaDom: false, x: cx, y: cy, label };
        })()`,
        true,
      )) as { found: boolean; disabled?: boolean; clickedViaDom?: boolean; x?: number; y?: number; label?: string };

      if (!located.found) {
        throw new Error(`Element not found (${label}). Call browser_snapshot to get current element refs.`);
      }
      if (located.disabled) {
        throw new Error(`Element (${label}) is disabled.`);
      }

      if (!located.clickedViaDom && typeof located.x === 'number' && typeof located.y === 'number') {
        this.inAgentAction = true;
        try {
          view.webContents.focus();
          view.webContents.sendInputEvent({ type: 'mouseMove', x: located.x, y: located.y });
          view.webContents.sendInputEvent({ type: 'mouseDown', x: located.x, y: located.y, button: 'left', clickCount: 1 });
          view.webContents.sendInputEvent({ type: 'mouseUp', x: located.x, y: located.y, button: 'left', clickCount: 1 });
        } finally {
          setTimeout(() => {
            this.inAgentAction = false;
          }, 80);
        }
      }

      await new Promise((r) => setTimeout(r, 150));
      if (view.webContents.isLoading()) {
        await this.waitShortLoad(view.webContents);
      }

      return {
        ok: true,
        tabId: tab.id,
        url: view.webContents.getURL() || tab.url,
        title: view.webContents.getTitle() || tab.title,
        message: `Clicked ${located.label || label}`,
      };
    } finally {
      this.agentBusy = false;
      this.scheduleStateEmit();
    }
  }

  public async type(
    target: { ref?: string; selector?: string; text: string; submit?: boolean },
    tabId?: string,
  ): Promise<BrowserActionResult> {
    const { tab, view } = this.requireLoadedView(tabId);
    const label = target.ref || target.selector || 'input';
    this.agentBusy = true;
    this.lastAction = { tool: 'type', summary: `${label}: ${target.text.slice(0, 30)}`, at: Date.now() };
    this.deps.onEvent({ kind: 'agent-action', tool: 'type', summary: label, tabId: tab.id, url: tab.url });
    this.scheduleStateEmit();

    try {
      const res = (await view.webContents.executeJavaScript(
        `(() => {
          const ref = ${JSON.stringify(target.ref ?? null)};
          const sel = ${JSON.stringify(target.selector ?? null)};
          const text = ${JSON.stringify(String(target.text ?? ''))};
          const submit = ${JSON.stringify(Boolean(target.submit))};
          let el = null;
          if (ref) el = document.querySelector('[data-skein-ref="' + CSS.escape(ref) + '"]');
          if (!el && sel) el = document.querySelector(sel);
          if (!el) return { found: false };
          if (el.disabled) return { found: true, disabled: true };
          el.scrollIntoView({ block: 'center', inline: 'center' });
          const prevOutline = el.style.outline;
          el.style.outline = '2px solid #73cd94';
          setTimeout(() => { el.style.outline = prevOutline; }, 900);
          el.focus();
          if (el.isContentEditable) {
            el.textContent = text;
            el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
          } else {
            const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            const desc = Object.getOwnPropertyDescriptor(proto, 'value');
            if (desc && desc.set) desc.set.call(el, text);
            else el.value = text;
            el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }
          if (submit && el.form && typeof el.form.requestSubmit === 'function') {
            el.form.requestSubmit();
            return { found: true, submittedForm: true };
          }
          return { found: true, submittedForm: false };
        })()`,
        true,
      )) as { found: boolean; disabled?: boolean; submittedForm?: boolean };

      if (!res.found) {
        throw new Error(`Input element not found (${label}). Call browser_snapshot to get current element refs.`);
      }
      if (res.disabled) {
        throw new Error(`Input element (${label}) is disabled.`);
      }

      if (target.submit && !res.submittedForm) {
        this.inAgentAction = true;
        try {
          view.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
          view.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
          view.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
        } finally {
          setTimeout(() => {
            this.inAgentAction = false;
          }, 80);
        }
      }

      await new Promise((r) => setTimeout(r, 120));
      if (view.webContents.isLoading()) {
        await this.waitShortLoad(view.webContents);
      }

      return {
        ok: true,
        tabId: tab.id,
        url: view.webContents.getURL() || tab.url,
        title: view.webContents.getTitle() || tab.title,
        message: `Typed into ${label}${target.submit ? ' and submitted' : ''}`,
      };
    } finally {
      this.agentBusy = false;
      this.scheduleStateEmit();
    }
  }

  public async press(key: string, tabId?: string): Promise<BrowserActionResult> {
    const { tab, view } = this.requireLoadedView(tabId);
    const { keyCode, modifiers } = parseKeyChord(key);
    this.agentBusy = true;
    this.lastAction = { tool: 'press', summary: key, at: Date.now() };
    this.deps.onEvent({ kind: 'agent-action', tool: 'press', summary: key, tabId: tab.id, url: tab.url });
    this.scheduleStateEmit();

    this.inAgentAction = true;
    try {
      view.webContents.focus();
      view.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      if (keyCode.length === 1 && modifiers.length === 0) {
        view.webContents.sendInputEvent({ type: 'char', keyCode });
      }
      view.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
      await new Promise((r) => setTimeout(r, 100));
      return {
        ok: true,
        tabId: tab.id,
        url: view.webContents.getURL() || tab.url,
        title: view.webContents.getTitle() || tab.title,
        message: `Pressed ${key}`,
      };
    } finally {
      setTimeout(() => {
        this.inAgentAction = false;
      }, 80);
      this.agentBusy = false;
      this.scheduleStateEmit();
    }
  }

  public async scroll(
    opts: { delta?: number; deltaY?: number; deltaX?: number },
    tabId?: string,
  ): Promise<BrowserActionResult> {
    const { tab, view } = this.requireLoadedView(tabId);
    const dy = Number.isFinite(opts.deltaY) ? Number(opts.deltaY) : Number.isFinite(opts.delta) ? Number(opts.delta) : 500;
    const dx = Number.isFinite(opts.deltaX) ? Number(opts.deltaX) : 0;
    this.agentBusy = true;
    this.lastAction = { tool: 'scroll', summary: `dx=${dx}, dy=${dy}`, at: Date.now() };
    this.scheduleStateEmit();

    try {
      const pos = (await view.webContents.executeJavaScript(
        `(() => {
          window.scrollBy(${JSON.stringify(dx)}, ${JSON.stringify(dy)});
          return { x: Math.round(window.scrollX), y: Math.round(window.scrollY), h: document.documentElement.scrollHeight };
        })()`,
        true,
      )) as { x: number; y: number; h: number };
      return {
        ok: true,
        tabId: tab.id,
        url: tab.url,
        title: tab.title,
        message: `Scrolled to (${pos.x}, ${pos.y}) of ${pos.h}px`,
      };
    } finally {
      this.agentBusy = false;
      this.scheduleStateEmit();
    }
  }

  public async screenshot(
    name?: string,
    tabId?: string,
    sessionId?: string | null,
    cwd?: string | null,
  ): Promise<BrowserScreenshotResult> {
    const { tab, view } = this.requireLoadedView(tabId);
    this.agentBusy = true;
    this.lastAction = { tool: 'screenshot', summary: name || tab.title || tab.url, at: Date.now() };
    this.scheduleStateEmit();

    try {
      const activeCtx = this.deps.getActiveSessionContext();
      const targetSid = sessionId || activeCtx.sessionId || '';
      const baseDir = cwd || activeCtx.cwd || path.join(this.deps.getDataDir(), 'browser-shots');
      fs.mkdirSync(baseDir, { recursive: true });
      const rawName = (name || `browser-shot-${Date.now()}`).trim();
      const withExt = rawName.toLowerCase().endsWith('.png') ? rawName : `${rawName}.png`;
      const safeName = sanitizeDownloadFilename(withExt);
      const targetPath = uniqueFilePath(baseDir, safeName);

      const img = await view.webContents.capturePage();
      const size = img.getSize();
      fs.writeFileSync(targetPath, img.toPNG());
      if (targetSid) {
        this.deps.registerVisibleFile(targetSid, targetPath);
      }
      this.deps.onEvent({
        kind: 'screenshot-saved',
        path: targetPath,
        name: path.basename(targetPath),
        sessionId: targetSid,
        tabId: tab.id,
        url: tab.url,
      });

      return {
        ok: true,
        tabId: tab.id,
        url: tab.url,
        title: tab.title,
        path: targetPath,
        name: path.basename(targetPath),
        width: size.width,
        height: size.height,
      };
    } finally {
      this.agentBusy = false;
      this.scheduleStateEmit();
    }
  }

  public async tabsAction(
    action: 'new' | 'list' | 'switch' | 'close',
    tabId?: string,
    url?: string,
  ): Promise<{ ok: boolean; activeTabId: string | null; tabs: BrowserTabDto[]; error?: string }> {
    if (action === 'list') {
      return { ok: true, activeTabId: this.activeTabId, tabs: this.getSnapshot().tabs };
    }
    if (action === 'new') {
      const res = await this.newTab(url, { fromAgent: true });
      return { ok: res.ok, activeTabId: res.snapshot.activeTabId, tabs: res.snapshot.tabs, ...(res.error ? { error: res.error } : {}) };
    }
    if (action === 'switch') {
      if (!tabId) return { ok: false, activeTabId: this.activeTabId, tabs: this.getSnapshot().tabs, error: 'tab id is required for switch' };
      const snap = this.switchTab(tabId);
      return { ok: true, activeTabId: snap.activeTabId, tabs: snap.tabs };
    }
    if (action === 'close') {
      const target = tabId || this.activeTabId;
      if (!target) return { ok: false, activeTabId: null, tabs: [], error: 'No tab to close' };
      const snap = this.closeTab(target);
      return { ok: true, activeTabId: snap.activeTabId, tabs: snap.tabs };
    }
    return { ok: false, activeTabId: this.activeTabId, tabs: this.getSnapshot().tabs, error: `Unknown tabs action: ${String(action)}` };
  }

  public clearBrowsingData(): Promise<BrowserStateSnapshot> {
    return (async () => {
      await this.browserSession.clearStorageData();
      await this.browserSession.clearCache();
      this.takeoverActive = false;
      this.scheduleStateEmit(true);
      return this.getSnapshot();
    })();
  }

  public dispose(): void {
    this.disposed = true;
    if (this.emitTimer) {
      clearTimeout(this.emitTimer);
      this.emitTimer = null;
    }
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.persistTabsNow();
    if (this.downloadHandlerRegistered) {
      this.browserSession.removeListener('will-download', this.onWillDownload);
      this.downloadHandlerRegistered = false;
    }
    for (const tab of [...this.tabs]) {
      this.destroyTabRecord(tab);
    }
    this.attachedView = null;
  }
}
