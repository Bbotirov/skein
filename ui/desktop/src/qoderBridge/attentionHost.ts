import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, Menu, Notification, Tray, nativeImage } from 'electron';
import type { AppSettings } from '../shared/settings';
import { shouldNotify, TRAY_MENU, type AttentionReason, type TrayAction } from '../shared/attention';
import type { DeepLinkPayload } from '../shared/ipc';

interface AttentionHostDeps {
  getWindow: () => BrowserWindow | null;
  getSettings: () => AppSettings;
  emitDeepLink: (payload: DeepLinkPayload) => void;
}

export interface AttentionLogEntry {
  reason: AttentionReason;
  sessionId: string;
  title: string;
  body: string;
  shown: boolean;
}

function findTrayIcon(): string | null {
  const names = process.platform === 'win32' ? ['icon.ico', 'icon.png'] : ['iconTemplate.png'];
  const roots = [
    path.join(process.resourcesPath ?? '', 'images'),
    // Dev runs: the app path is ui/desktop whatever folder Electron was started from.
    path.join(app.getAppPath(), 'src', 'images'),
    path.join(process.cwd(), 'src', 'images'),
    path.join(__dirname, '..', 'images'),
    path.join(__dirname, 'images'),
    path.join(process.cwd(), 'images'),
  ];
  for (const root of roots) {
    for (const name of names) {
      const p = path.join(root, name);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

/** Passed by the Windows sign-in entry: Skein starts in the tray without showing its window. */
export const START_HIDDEN_ARG = '--start-hidden';

/** Skein tray, close-to-tray and OS notifications (S16-4 block D). */
export class AttentionHost {
  private tray: Tray | null = null;
  private quitting = false;
  private attached = new WeakSet<BrowserWindow>();
  private live = new Set<Notification>();
  private badgeCount = 0;
  readonly log: AttentionLogEntry[] = [];

  constructor(private deps: AttentionHostDeps) {
    app.on('before-quit', () => {
      this.quitting = true;
    });
    app.on('will-quit', () => this.destroyTray());
  }

  attachWindow(win: BrowserWindow): void {
    if (this.attached.has(win)) return;
    this.attached.add(win);
    this.ensureTray();
    win.on('close', (e) => {
      if (this.quitting) return;
      if (this.deps.getSettings().general.tray.onWindowClose !== 'minimizeToTray' || !this.tray) return;
      e.preventDefault();
      win.hide();
      this.refreshTrayMenu();
    });
    win.on('focus', () => win.flashFrame(false));
    win.on('show', () => this.refreshTrayMenu());
    win.on('hide', () => this.refreshTrayMenu());
  }

  startsHidden(): boolean {
    return process.argv.includes(START_HIDDEN_ARG) && this.hasTray();
  }

  applyOpenAtLogin(): void {
    // A dev or test run would register its own electron.exe.
    if (!app.isPackaged || process.env.QODER_E2E === '1') return;
    app.setLoginItemSettings({
      name: 'Skein',
      openAtLogin: this.deps.getSettings().general.openAtLogin,
      args: [START_HIDDEN_ARG],
    });
  }

  /** Shows work in progress on the taskbar button. */
  setBusy(busy: boolean): void {
    const win = this.deps.getWindow();
    if (!win || win.isDestroyed()) return;
    if (busy) win.setProgressBar(2, { mode: 'indeterminate' });
    else win.setProgressBar(-1);
  }

  hasTray(): boolean {
    return this.tray !== null && !this.tray.isDestroyed();
  }

  isQuitting(): boolean {
    return this.quitting;
  }

  trayItems(): Array<{ id: TrayAction; label: string }> {
    const visible = this.deps.getWindow()?.isVisible() ?? false;
    return TRAY_MENU.map((item) => (item.id === 'toggle' ? { ...item, label: visible ? 'Hide' : 'Show' } : item));
  }

  runTrayAction(id: TrayAction): void {
    const win = this.deps.getWindow();
    if (id === 'toggle') {
      if (win?.isVisible() && !win.isMinimized()) win.hide();
      else this.focusWindow();
    } else if (id === 'new-task') {
      this.focusWindow();
      this.deps.emitDeepLink({ kind: 'new-task', rawUrl: 'skein://tray/new-task' });
    } else if (id === 'quit') {
      this.quitting = true;
      app.quit();
    }
    this.refreshTrayMenu();
  }

  setBadge(count: number): void {
    this.badgeCount = Math.max(0, Math.floor(count));
    if (this.hasTray()) this.tray!.setToolTip(this.tooltip());
    app.setBadgeCount(this.badgeCount);
  }

  getBadge(): number {
    return this.badgeCount;
  }

  notify(reason: AttentionReason, sessionId: string, title: string, body: string): void {
    const win = this.deps.getWindow();
    const focused = Boolean(win && win.isVisible() && !win.isMinimized() && win.isFocused());
    const allowed = shouldNotify(reason, this.deps.getSettings(), focused);
    const entry: AttentionLogEntry = { reason, sessionId, title, body: body.slice(0, 240), shown: false };
    this.log.push(entry);
    if (this.log.length > 50) this.log.shift();
    if (!allowed) return;
    if (win && !focused) win.flashFrame(true);
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body: entry.body, silent: reason === 'turn' });
    this.live.add(n);
    const release = () => this.live.delete(n);
    n.on('click', () => {
      release();
      this.focusWindow();
      if (sessionId) this.deps.emitDeepLink({ kind: 'session', sessionId, rawUrl: `skein://session/${sessionId}` });
    });
    n.on('close', release);
    n.show();
    entry.shown = true;
  }

  private focusWindow(): void {
    const win = this.deps.getWindow();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }

  private tooltip(): string {
    return this.badgeCount > 0 ? `Skein - ${this.badgeCount} waiting` : 'Skein';
  }

  private ensureTray(): void {
    if (this.hasTray()) return;
    const icon = findTrayIcon();
    if (!icon) return;
    try {
      const image = nativeImage.createFromPath(icon);
      this.tray = new Tray(process.platform === 'win32' ? image.resize({ width: 16, height: 16 }) : image);
      this.tray.setToolTip(this.tooltip());
      if (process.platform === 'win32') this.tray.on('click', () => this.runTrayAction('toggle'));
      this.refreshTrayMenu();
    } catch (err) {
      console.warn('[attention] tray unavailable:', err);
      this.tray = null;
    }
  }

  private refreshTrayMenu(): void {
    if (!this.hasTray()) return;
    const menu = Menu.buildFromTemplate(
      this.trayItems().map((item) => ({ id: item.id, label: item.label, click: () => this.runTrayAction(item.id) })),
    );
    this.tray!.setContextMenu(menu);
  }

  private destroyTray(): void {
    if (this.tray && !this.tray.isDestroyed()) this.tray.destroy();
    this.tray = null;
  }
}
