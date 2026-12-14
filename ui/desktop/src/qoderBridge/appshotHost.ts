import { execFile, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, desktopCapturer, screen } from 'electron';
import type { AppShotPayload } from '../shared/computerUse';
import type { AppshotShortcut } from '../shared/appshot';
import {
  appshotAttachmentName,
  computeAppShotCrop,
  effectiveAppshotShortcut,
  pickDisplayForWindow,
  type AppShotDisplay,
  type AppShotRect,
} from '../shared/appshot';
import { AppShotTriggerServer } from './appshotServer';
import { APPSHOT_FOREGROUND_PS1, APPSHOT_HELPER_PS1 } from './appshotScripts';
import { writeUtf8NoBom } from './providerConfig';

export interface AppShotSettingsInput {
  enabled: boolean;
  shortcut: AppshotShortcut;
}

export interface AppShotHostOptions {
  dataDir: string;
  getSettings: () => AppShotSettingsInput;
  onCaptured: (payload: AppShotPayload) => void;
  powershellPath?: string;
  /** E2E: keep the loopback endpoint and capture path, but never install a real keyboard hook. */
  skipHookProcess?: boolean;
  dataUrlLimitBytes?: number;
}

interface ForegroundInfo {
  ok: boolean;
  error?: string;
  hwnd: number;
  pid: number;
  title: string;
  className: string;
  processName: string;
  rect: AppShotRect;
  self: boolean;
  fallbackUsed: boolean;
}

const SHORTCUT_LABEL: Record<AppshotShortcut, string> = {
  shiftShift: 'Shift+Shift',
  ctrlCtrl: 'Ctrl+Ctrl',
  altAlt: 'Alt+Alt',
  off: 'Off',
};

function defaultPowershell(): string {
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  return path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

function nativeHwnd(win: BrowserWindow): number | null {
  try {
    const buf = win.getNativeWindowHandle();
    if (!buf || buf.length === 0) return null;
    if (buf.length >= 8) return Number(buf.readBigUInt64LE(0));
    return buf.readUInt32LE(0);
  } catch {
    return null;
  }
}

function timestampForFile(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Own AppShot runtime: loopback trigger endpoint + hidden PowerShell keyboard helper + capture. */
export class AppShotHost {
  private readonly dataDir: string;
  private readonly helperDir: string;
  private readonly shotsDir: string;
  private readonly getSettings: () => AppShotSettingsInput;
  private readonly onCaptured: (payload: AppShotPayload) => void;
  private readonly powershell: string;
  private readonly skipHookProcess: boolean;
  private readonly dataUrlLimitBytes: number;
  private server: AppShotTriggerServer | null = null;
  private helper: ChildProcess | null = null;
  private helperRunning = false;
  private applied: AppshotShortcut | null = null;
  private applyChain: Promise<void> = Promise.resolve();
  private captureChain: Promise<unknown> = Promise.resolve();
  private stopping = false;
  private reason = '';
  private lastError = '';
  private scriptsWritten = false;

  constructor(opts: AppShotHostOptions) {
    this.dataDir = path.resolve(opts.dataDir);
    this.helperDir = path.join(this.dataDir, 'appshot', 'helper');
    this.shotsDir = path.join(this.dataDir, 'appshots');
    this.getSettings = opts.getSettings;
    this.onCaptured = opts.onCaptured;
    this.powershell = opts.powershellPath ?? defaultPowershell();
    this.skipHookProcess = opts.skipHookProcess ?? process.env.QODER_E2E === '1';
    this.dataUrlLimitBytes = opts.dataUrlLimitBytes ?? 6 * 1024 * 1024;
  }

  public isHelperAvailable(): boolean {
    return process.platform === 'win32' && fs.existsSync(this.powershell);
  }

  public isHookRunning(): boolean {
    return this.helperRunning && this.helper !== null && this.helper.exitCode === null;
  }

  public getShortcut(): AppshotShortcut {
    return this.applied ?? 'off';
  }

  public statusReason(): string {
    if (this.applied === 'off') return 'Off — the global AppShot shortcut is disabled.';
    if (!this.isHelperAvailable()) return 'AppShot runtime unavailable: Windows PowerShell was not found.';
    if (this.lastError) return `Last capture failed: ${this.lastError}`;
    if (this.skipHookProcess) return 'Test mode: keyboard hook is not started; loopback trigger endpoint is active.';
    if (this.isHookRunning()) return `Listening — double-tap ${SHORTCUT_LABEL[this.applied ?? 'shiftShift']}`;
    return this.reason || 'Keyboard helper is not running.';
  }

  public bridgeInfo(): { url: string; token: string } | null {
    return this.server?.info ?? null;
  }

  private writeScripts(): void {
    if (this.scriptsWritten) return;
    fs.mkdirSync(this.helperDir, { recursive: true });
    writeUtf8NoBom(path.join(this.helperDir, 'appshot-helper.ps1'), APPSHOT_HELPER_PS1);
    writeUtf8NoBom(path.join(this.helperDir, 'foreground-window.ps1'), APPSHOT_FOREGROUND_PS1);
    this.scriptsWritten = true;
  }

  private stopHelper(): void {
    const child = this.helper;
    this.helper = null;
    this.helperRunning = false;
    if (child && child.exitCode === null) {
      try {
        child.kill();
      } catch {
        // already gone
      }
    }
  }

  /** Applies the setting; serialized so rapid setting changes cannot leave an orphan helper. */
  public applySettings(settings?: AppShotSettingsInput): Promise<void> {
    const wanted = effectiveAppshotShortcut(settings ?? this.getSettings());
    this.applyChain = this.applyChain.then(() => this.applyNow(wanted)).catch(() => undefined);
    return this.applyChain;
  }

  private async applyNow(shortcut: AppshotShortcut): Promise<void> {
    if (this.stopping) return;
    if (this.applied === shortcut) {
      if (shortcut === 'off' || this.server) return;
    }
    this.stopHelper();
    if (shortcut === 'off') {
      await this.server?.close().catch(() => undefined);
      this.server = null;
      this.applied = 'off';
      this.reason = 'Off';
      return;
    }
    if (!this.isHelperAvailable()) {
      await this.server?.close().catch(() => undefined);
      this.server = null;
      this.applied = shortcut;
      this.reason = 'Windows PowerShell is not available';
      return;
    }
    this.writeScripts();
    if (!this.server) {
      const token = crypto.randomBytes(18).toString('hex');
      this.server = new AppShotTriggerServer({
        token,
        onTrigger: (trigger) => {
          void this.triggerFromHook(trigger.modifier);
        },
      });
      try {
        await this.server.start();
      } catch (err) {
        this.server = null;
        this.reason = `Loopback endpoint failed: ${err instanceof Error ? err.message : String(err)}`;
        this.applied = shortcut;
        return;
      }
    }
    this.applied = shortcut;
    this.lastError = '';
    if (this.skipHookProcess) {
      this.reason = 'Test mode: keyboard hook is not started; loopback trigger endpoint is active.';
      return;
    }
    const info = this.server.info;
    if (!info) {
      this.reason = 'Loopback endpoint is not running';
      return;
    }
    const port = new URL(info.url).port;
    try {
      const child = spawn(
        this.powershell,
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-WindowStyle',
          'Hidden',
          '-File',
          path.join(this.helperDir, 'appshot-helper.ps1'),
          '-Port',
          port,
          '-Token',
          info.token,
          '-Modifier',
          shortcut,
        ],
        { windowsHide: true, stdio: 'ignore' },
      );
      this.helper = child;
      this.helperRunning = true;
      this.reason = `Listening — double-tap ${SHORTCUT_LABEL[shortcut]}`;
      child.once('exit', (code) => {
        if (this.helper === child) {
          this.helper = null;
          this.helperRunning = false;
          this.reason = `Keyboard helper stopped (exit ${code ?? 'unknown'})`;
        }
      });
      child.once('error', (err) => {
        if (this.helper === child) {
          this.helper = null;
          this.helperRunning = false;
          this.reason = `Keyboard helper failed: ${err.message}`;
        }
      });
    } catch (err) {
      this.helperRunning = false;
      this.reason = `Keyboard helper failed to start: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  private runForegroundProbe(): Promise<ForegroundInfo> {
    const selfHwnds = BrowserWindow.getAllWindows()
      .map((w) => nativeHwnd(w))
      .filter((v): v is number => typeof v === 'number' && v > 0);
    const script = path.join(this.helperDir, 'foreground-window.ps1');
    return new Promise((resolve, reject) => {
      execFile(
        this.powershell,
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          script,
          '-SelfPid',
          String(process.pid),
          '-SelfHwnds',
          selfHwnds.join(','),
        ],
        { windowsHide: true, timeout: 20_000, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 },
        (err, stdout, stderr) => {
          if (err) {
            const detail = String(stderr || err.message || err).trim().split(/\r?\n/)[0];
            reject(new Error(`Foreground window probe failed: ${detail}`));
            return;
          }
          const text = String(stdout || '').replace(/^\uFEFF/, '').trim();
          const start = text.indexOf('{');
          if (start < 0) {
            reject(new Error('Foreground window probe returned no data'));
            return;
          }
          try {
            const parsed = JSON.parse(text.slice(start)) as ForegroundInfo;
            if (!parsed.ok) {
              reject(new Error(parsed.error || 'Foreground window is unavailable'));
              return;
            }
            resolve(parsed);
          } catch {
            reject(new Error('Foreground window probe returned malformed JSON'));
          }
        },
      );
    });
  }

  private triggerFromHook(modifier: string): Promise<void> {
    if (this.stopping) return Promise.resolve();
    const job = this.captureChain.then(async () => {
      if (this.stopping) return;
      // Already on the capture queue: call doCapture directly (capture() would enqueue behind this job).
      await this.doCapture({ allowSelf: true, emitEvent: true, trigger: 'shortcut', hookModifier: modifier });
    });
    this.captureChain = job.catch((err) => {
      this.lastError = err instanceof Error ? err.message : String(err);
      console.warn('[appshot] trigger capture failed:', this.lastError);
    });
    return job;
  }

  public capture(opts: { allowSelf?: boolean; emitEvent?: boolean; trigger?: 'click' | 'test' | 'shortcut'; hookModifier?: string } = {}): Promise<AppShotPayload> {
    const job = this.captureChain.then(() => this.doCapture(opts));
    this.captureChain = job.catch(() => undefined);
    return job;
  }

  private async doCapture(opts: { allowSelf?: boolean; emitEvent?: boolean; trigger?: string; hookModifier?: string }): Promise<AppShotPayload> {
    if (process.platform !== 'win32') throw new Error('AppShot captures Windows desktop windows only');
    if (!this.isHelperAvailable()) throw new Error('AppShot runtime unavailable: Windows PowerShell was not found');
    this.writeScripts();
    let info: ForegroundInfo;
    try {
      info = await this.runForegroundProbe();
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      throw err;
    }
    if (info.self && opts.allowSelf === false) {
      const msg = 'Skein is in the foreground and no other window is available';
      this.lastError = msg;
      throw new Error(msg);
    }
    const displays = screen.getAllDisplays();
    const displayDescs: AppShotDisplay[] = displays.map((d) => ({
      bounds: { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height },
      scaleFactor: d.scaleFactor || 1,
    }));
    const displayIndex = pickDisplayForWindow(info.rect, displayDescs);
    if (displayIndex < 0) throw new Error('No display contains the foreground window');
    const display = displays[displayIndex];
    const displayDesc = displayDescs[displayIndex];
    const thumbRequest = {
      width: Math.max(1, Math.round(display.size.width * display.scaleFactor)),
      height: Math.max(1, Math.round(display.size.height * display.scaleFactor)),
    };
    let sources: Electron.DesktopCapturerSource[];
    try {
      sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: thumbRequest, fetchWindowIcons: false });
    } catch (err) {
      const msg = `Screen capture failed: ${err instanceof Error ? err.message : String(err)}`;
      this.lastError = msg;
      throw new Error(msg, { cause: err });
    }
    const source = sources.find((s) => String(s.display_id) === String(display.id)) ?? sources[0];
    if (!source) throw new Error('No screen source is available for capture');
    const thumb = source.thumbnail;
    if (!thumb || thumb.isEmpty()) throw new Error('Screen capture returned an empty image');
    const thumbSize = thumb.getSize();
    let cropRect: AppShotRect;
    try {
      cropRect = computeAppShotCrop(info.rect, displayDesc, thumbSize);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.lastError = msg;
      throw new Error(msg, { cause: err });
    }
    const cropped = thumb.crop(cropRect);
    const png = cropped.toPNG();
    if (!png || png.length === 0) throw new Error('Cropped AppShot is empty');
    fs.mkdirSync(this.shotsDir, { recursive: true });
    const now = new Date();
    const fileName = `appshot-${timestampForFile(now)}-${crypto.randomBytes(3).toString('hex')}.png`;
    const imagePath = path.join(this.shotsDir, fileName);
    fs.writeFileSync(imagePath, png);
    this.lastError = '';
    const title = info.title || info.processName || 'Window';
    const previewUrl = png.length <= this.dataUrlLimitBytes ? `data:image/png;base64,${png.toString('base64')}` : undefined;
    const payload: AppShotPayload = {
      capturedAt: now.toISOString(),
      window: {
        id: info.hwnd,
        app: info.processName || title,
        processName: info.processName || undefined,
        pid: info.pid,
        title,
        className: info.className || undefined,
        bounds: info.rect,
      },
      imagePath,
      attachment: {
        id: `appshot-${now.getTime()}-${crypto.randomBytes(2).toString('hex')}`,
        name: appshotAttachmentName(title),
        kind: 'image',
        path: imagePath,
        size: png.length,
        mimeType: 'image/png',
        ...(previewUrl ? { previewUrl } : {}),
        contextText: `AppShot of "${title}" (${info.processName || 'window'}${info.fallbackUsed ? ', top-most other window' : ''}). Window rect ${info.rect.x},${info.rect.y} ${info.rect.width}x${info.rect.height}.`,
      },
    };
    if (opts.emitEvent) {
      try {
        this.onCaptured(payload);
      } catch {
        // renderer notification must not fail the capture
      }
    }
    return payload;
  }

  public async dispose(): Promise<void> {
    this.stopping = true;
    this.stopHelper();
    await this.applyChain.catch(() => undefined);
    await this.captureChain.catch(() => undefined);
    await this.server?.close().catch(() => undefined);
    this.server = null;
    this.applied = 'off';
  }
}
