// S22c-H Record & Replay host: owns the recording session, loopback endpoint, helper process, timer and artifacts.
// The loopback server is the only bridge between the per-session stdio MCP server (record-mcp.mjs), the Windows
// helper (recordReplayHelper.ts) and this host; everything is bound to 127.0.0.1 with a per-run token.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { writeUtf8NoBom, writeUtf8NoBomAtomic } from './providerConfig';
import { RECORD_HELPER_PS1 } from './recordReplayHelper';
import {
  RECORDING_CANCELLED_MESSAGE,
  RECORDING_DEFAULT_DURATION_SECONDS,
  RECORDING_DONE_MESSAGE,
  RECORDING_MAX_BODY_BYTES,
  RECORDING_MAX_EVENTS,
  RECORDING_MAX_SCREENSHOTS,
  RECORDING_SCREENSHOT_MODES,
  buildRecordedEvent,
  helperRawToRecorded,
  normalizeRecordingOptions,
  toToolEndReason,
  type EventContext,
  type HelperRawEvent,
  type KeyConversionState,
  type RecordedEvent,
  type RecordingContinuePayload,
  type RecordingEndReason,
  type RecordingOptions,
  type RecordingSessionFile,
  type RecordingScreenshotMode,
  type RecordingStatus,
  type RecordingUiState,
} from '../shared/recordReplay';
import { listenOnLoopback } from '../loopbackListen';

export interface RecordSkillInput {
  name: string;
  description: string;
  body: string;
  allowedTools?: string[];
}

export interface RecordReplayHostOptions {
  dataDir: string;
  powershellPath?: string;
  skipHookProcess?: boolean;
  isE2E?: boolean;
  createSkill: (input: RecordSkillInput) => unknown;
  onStateChanged?: (state: RecordingUiState) => void;
  onContinue?: (payload: RecordingContinuePayload) => void;
  getOwnerSessionId?: () => string | null;
  /** Saves a PNG into the session folder; returns true when the file exists afterwards. */
  captureScreen?: (sessionDir: string, fileName: string) => Promise<boolean>;
}

interface ActiveRecording {
  id: string;
  dir: string;
  eventsPath: string;
  metadataPath: string;
  ownerSessionId: string | null;
  session: RecordingSessionFile;
  seq: number;
  events: RecordedEvent[];
  screenshots: string[];
  timer: NodeJS.Timeout | null;
  textFlushTimer: NodeJS.Timeout | null;
  helper: ChildProcess | null;
  ctx: EventContext;
  keyState: KeyConversionState;
  chain: Promise<void>;
}

interface LastSession {
  id: string;
  dir: string;
  eventsPath: string;
  metadataPath: string;
  sessionId: string | null;
  startedAt: string;
  endedAt: string | null;
  maxDurationSeconds: number;
  screenshotMode: RecordingScreenshotMode;
  endReason?: RecordingEndReason;
  eventCount: number;
}

function defaultPowershell(): string {
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  return path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function emptyStatus(options?: RecordingOptions): RecordingStatus {
  return {
    isRecording: false,
    recordingId: null,
    sessionId: null,
    startedAt: null,
    maxDurationSeconds: options?.maxDurationSeconds ?? RECORDING_DEFAULT_DURATION_SECONDS,
    screenshotMode: options?.screenshotMode ?? 'off',
    eventsPath: null,
    metadataPath: null,
    sessionDirectoryPath: null,
  };
}

export class RecordReplayHost {
  private readonly opts: RecordReplayHostOptions;
  private readonly dataDir: string;
  private readonly recordingsDir: string;
  private readonly helperDir: string;
  private readonly powershell: string;
  private readonly skipHookProcess: boolean;
  private readonly isE2E: boolean;
  private readonly token: string;
  private server: http.Server | null = null;
  private port: number | null = null;
  private starting: Promise<{ url: string; token: string }> | null = null;
  private active: ActiveRecording | null = null;
  private last: LastSession | null = null;
  private disposed = false;

  constructor(options: RecordReplayHostOptions) {
    this.opts = options;
    this.dataDir = path.resolve(options.dataDir);
    this.recordingsDir = path.join(this.dataDir, 'recordings');
    this.helperDir = path.join(this.dataDir, 'record', 'helper');
    this.powershell = options.powershellPath ?? defaultPowershell();
    this.skipHookProcess = options.skipHookProcess ?? process.env.QODER_E2E === '1';
    this.isE2E = options.isE2E ?? process.env.QODER_E2E === '1';
    this.token = crypto.randomBytes(18).toString('hex');
  }

  public isHelperAvailable(): boolean {
    return process.platform === 'win32' && fs.existsSync(this.powershell);
  }

  public get info(): { url: string; token: string } | null {
    return this.port ? { url: `http://127.0.0.1:${this.port}`, token: this.token } : null;
  }

  public ensureStarted(): Promise<{ url: string; token: string }> {
    if (this.port) return Promise.resolve({ url: `http://127.0.0.1:${this.port}`, token: this.token });
    if (this.starting) return this.starting;
    this.starting = new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        void this.handleRequest(req, res).catch((err) => {
          this.sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
        });
      });
      server.once('error', (err) => {
        this.starting = null;
        reject(err);
      });
      listenOnLoopback(server, () => {
        const addr = server.address();
        if (!addr || typeof addr === 'string') {
          server.close();
          this.starting = null;
          reject(new Error('Record & Replay endpoint has no port'));
          return;
        }
        this.server = server;
        this.port = addr.port;
        resolve({ url: `http://127.0.0.1:${addr.port}`, token: this.token });
      });
    });
    return this.starting;
  }

  private tokenMatches(header: string | string[] | undefined): boolean {
    const given = Array.isArray(header) ? header[0] : header;
    if (typeof given !== 'string') return false;
    const a = Buffer.from(given, 'utf8');
    const b = Buffer.from(this.token, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  private sendJson(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  }

  private readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    return new Promise((resolve) => {
      let size = 0;
      const chunks: Buffer[] = [];
      let tooBig = false;
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > RECORDING_MAX_BODY_BYTES) {
          tooBig = true;
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (tooBig) return resolve({});
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          resolve(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {});
        } catch {
          resolve({});
        }
      });
    });
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const route = (req.url || '/').split('?')[0];
    if (req.method !== 'POST') {
      this.sendJson(res, 405, { ok: false, error: 'method not allowed' });
      return;
    }
    if (!this.tokenMatches(req.headers['x-skein-token'])) {
      this.sendJson(res, 403, { ok: false, error: 'forbidden' });
      return;
    }
    const body = await this.readBody(req);
    try {
      if (route === '/mcp/start') {
        this.sendJson(res, 200, this.start(body));
      } else if (route === '/mcp/status') {
        this.sendJson(res, 200, this.status());
      } else if (route === '/mcp/stop') {
        this.sendJson(res, 200, await this.finalize('stopped', false));
      } else if (route === '/mcp/create-skill') {
        this.sendJson(res, 200, this.createSkillFromRecording(body));
      } else if (route === '/helper/events') {
        await this.handleHelper(body);
        this.sendJson(res, 200, { ok: true });
      } else if (route === '/control/event') {
        if (!this.isE2E) {
          this.sendJson(res, 404, { ok: false, error: 'not found' });
          return;
        }
        const event = await this.handleControlEvent(body);
        this.sendJson(res, 200, { ok: true, event });
      } else {
        this.sendJson(res, 404, { ok: false, error: 'not found' });
      }
    } catch (err) {
      this.sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }

  private toolStatusFromActive(active: ActiveRecording): RecordingStatus {
    return {
      isRecording: true,
      recordingId: active.id,
      sessionId: active.ownerSessionId,
      startedAt: active.session.startedAt,
      maxDurationSeconds: active.session.maxDurationSeconds,
      screenshotMode: active.session.screenshotMode,
      eventsPath: active.eventsPath,
      metadataPath: active.metadataPath,
      sessionDirectoryPath: active.dir,
      eventCount: active.seq,
    };
  }

  private toolStatusFromLast(last: LastSession): RecordingStatus {
    return {
      isRecording: false,
      recordingId: last.id,
      sessionId: last.sessionId,
      startedAt: last.startedAt,
      maxDurationSeconds: last.maxDurationSeconds,
      screenshotMode: last.screenshotMode,
      eventsPath: last.eventsPath,
      metadataPath: last.metadataPath,
      sessionDirectoryPath: last.dir,
      ...(last.endReason ? { endReason: toToolEndReason(last.endReason) } : {}),
      eventCount: last.eventCount,
    };
  }

  public status(): RecordingStatus {
    if (this.active) return this.toolStatusFromActive(this.active);
    if (this.last) return this.toolStatusFromLast(this.last);
    return emptyStatus();
  }

  public uiState(): RecordingUiState {
    const base: RecordingUiState = this.active
      ? { ...this.toolStatusFromActive(this.active), endedAt: null }
      : this.last
        ? { ...this.toolStatusFromLast(this.last), endedAt: this.last.endedAt }
        : emptyStatus();
    if (this.isE2E && this.info) base.control = this.info;
    return base;
  }

  private emitState(): void {
    try {
      this.opts.onStateChanged?.(this.uiState());
    } catch {
      // listener errors never break the recording
    }
  }

  public start(args: unknown): RecordingStatus {
    if (this.disposed) throw new Error('Record & Replay is shutting down');
    const options = normalizeRecordingOptions(args);
    if (this.active) {
      const owner = this.opts.getOwnerSessionId?.() ?? null;
      if (owner && this.active.ownerSessionId && owner === this.active.ownerSessionId) {
        return this.toolStatusFromActive(this.active);
      }
      return {
        ...this.toolStatusFromActive(this.active),
        isRecording: false,
        conflict: true,
        error: 'Another task already owns the active recording; it was not replaced.',
      };
    }
    if (!this.info) throw new Error('Record & Replay endpoint is not started');
    const now = new Date();
    const id = `rec-${stamp(now)}-${crypto.randomBytes(2).toString('hex')}`;
    const dir = path.join(this.recordingsDir, id);
    fs.mkdirSync(dir, { recursive: true });
    const eventsPath = path.join(dir, 'events.jsonl');
    const metadataPath = path.join(dir, 'session.json');
    writeUtf8NoBom(eventsPath, '');
    const ownerSessionId = this.opts.getOwnerSessionId?.() ?? null;
    const session: RecordingSessionFile = {
      version: 1,
      id,
      startedAt: now.toISOString(),
      maxDurationSeconds: options.maxDurationSeconds,
      screenshotMode: options.screenshotMode,
      sessionId: ownerSessionId,
      eventsPath: 'events.jsonl',
    };
    writeUtf8NoBomAtomic(metadataPath, `${JSON.stringify(session, null, 2)}\n`);
    const active: ActiveRecording = {
      id,
      dir,
      eventsPath,
      metadataPath,
      ownerSessionId,
      session,
      seq: 0,
      events: [],
      screenshots: [],
      timer: null,
      textFlushTimer: null,
      helper: null,
      ctx: {},
      keyState: { pendingText: '' },
      chain: Promise.resolve(),
    };
    active.timer = setTimeout(() => {
      void this.finalize('max_duration', true).catch(() => undefined);
    }, options.maxDurationSeconds * 1000);
    this.active = active;
    this.startHelper(active);
    this.emitState();
    return this.toolStatusFromActive(active);
  }

  private startHelper(active: ActiveRecording): void {
    if (this.skipHookProcess || !this.isHelperAvailable() || !this.info) return;
    try {
      fs.mkdirSync(this.helperDir, { recursive: true });
      const scriptPath = path.join(this.helperDir, 'record-helper.ps1');
      if (!fs.existsSync(scriptPath)) writeUtf8NoBom(scriptPath, RECORD_HELPER_PS1);
      const port = new URL(this.info.url).port;
      const child = spawn(
        this.powershell,
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-Port', port, '-Token', this.token],
        { windowsHide: true, stdio: 'ignore' },
      );
      active.helper = child;
      child.once('exit', () => {
        if (active.helper === child) active.helper = null;
      });
      child.once('error', () => {
        if (active.helper === child) active.helper = null;
      });
    } catch {
      active.helper = null;
    }
  }

  private stopHelper(active: ActiveRecording): void {
    const child = active.helper;
    active.helper = null;
    if (child && child.exitCode === null) {
      try {
        child.kill();
      } catch {
        // already gone
      }
    }
  }

  private async captureFor(active: ActiveRecording, kind: 'window_changes' | 'interaction_settled'): Promise<string | undefined> {
    const mode = active.session.screenshotMode;
    if (mode !== kind || !this.opts.captureScreen) return undefined;
    if (active.screenshots.length >= RECORDING_MAX_SCREENSHOTS) return undefined;
    const fileName = `shot-${String(active.screenshots.length + 1).padStart(4, '0')}.png`;
    try {
      const ok = await this.opts.captureScreen(active.dir, fileName);
      if (!ok) return undefined;
      active.screenshots.push(fileName);
      return fileName;
    } catch {
      return undefined;
    }
  }

  private enqueueEvent(active: ActiveRecording, payload: Record<string, unknown>): Promise<RecordedEvent | null> {
    const job = active.chain.then(async () => {
      if (this.active !== active) return null;
      if (active.seq >= RECORDING_MAX_EVENTS) return null;
      const ts = new Date().toISOString();
      const event = buildRecordedEvent(payload, active.seq + 1, ts, active.ctx);
      if (!event) return null;
      if (event.kind === 'window.changed') {
        active.ctx.windowTitle = event.title ?? active.ctx.windowTitle;
        if (event.processName) active.ctx.processName = event.processName;
        const shot = await this.captureFor(active, 'window_changes');
        if (shot) event.screenshot = shot;
      } else {
        const shot = await this.captureFor(active, 'interaction_settled');
        if (shot) event.screenshot = shot;
      }
      // Context fields that arrived with this payload become the context of subsequent events.
      const raw = payload as Record<string, unknown>;
      const ctxTitle = typeof raw.windowTitle === 'string' ? raw.windowTitle.trim() : '';
      if (ctxTitle && event.kind !== 'window.changed') active.ctx.windowTitle = ctxTitle.slice(0, 200);
      const focused = typeof raw.focusedElement === 'string' ? raw.focusedElement.trim() : '';
      if (focused) active.ctx.focusedElement = focused.slice(0, 200);
      active.seq += 1;
      active.events.push(event);
      fs.appendFileSync(active.eventsPath, `${JSON.stringify(event)}\n`, 'utf8');
      this.emitState();
      return event;
    });
    active.chain = job.then(
      () => undefined,
      () => undefined,
    );
    return job;
  }

  public handleControlEvent(payload: unknown): Promise<RecordedEvent | null> {
    if (!this.active) return Promise.resolve(null);
    if (!payload || typeof payload !== 'object') return Promise.resolve(null);
    return this.enqueueEvent(this.active, payload as Record<string, unknown>);
  }

  private flushPendingText(active: ActiveRecording): Promise<RecordedEvent | null> {
    if (!active.keyState.pendingText) return Promise.resolve(null);
    const text = active.keyState.pendingText;
    active.keyState.pendingText = '';
    return this.enqueueEvent(active, { kind: 'keyboard.text_input', text });
  }

  private scheduleTextFlush(active: ActiveRecording): void {
    if (active.textFlushTimer) clearTimeout(active.textFlushTimer);
    if (!active.keyState.pendingText) return;
    active.textFlushTimer = setTimeout(() => {
      active.textFlushTimer = null;
      if (this.active === active) void this.flushPendingText(active).catch(() => undefined);
    }, 1500);
  }

  private async handleHelper(body: Record<string, unknown>): Promise<void> {
    const active = this.active;
    if (!active) return;
    const win = (body.window && typeof body.window === 'object' ? body.window : {}) as Record<string, unknown>;
    const title = typeof win.title === 'string' ? win.title.trim() : '';
    const processName = typeof win.processName === 'string' ? win.processName.trim() : '';
    const focusedElement = typeof body.focusedElement === 'string' ? body.focusedElement.trim() : '';
    if (title && active.ctx.windowTitle && title !== active.ctx.windowTitle) {
      await this.enqueueEvent(active, {
        kind: 'window.changed',
        title,
        hwnd: typeof win.hwnd === 'number' ? win.hwnd : undefined,
        windowTitle: title,
        processName,
        focusedElement,
      });
    }
    if (title) active.ctx.windowTitle = title.slice(0, 200);
    if (processName) active.ctx.processName = processName.slice(0, 80);
    if (focusedElement) active.ctx.focusedElement = focusedElement.slice(0, 200);
    const rawEvents = Array.isArray(body.events) ? (body.events as HelperRawEvent[]) : [];
    if (rawEvents.length === 0) return;
    const logical = helperRawToRecorded(rawEvents, active.keyState);
    for (const ev of logical) {
      await this.enqueueEvent(active, ev);
    }
    this.scheduleTextFlush(active);
  }

  private stopTimers(active: ActiveRecording): void {
    if (active.timer) {
      clearTimeout(active.timer);
      active.timer = null;
    }
    if (active.textFlushTimer) {
      clearTimeout(active.textFlushTimer);
      active.textFlushTimer = null;
    }
  }

  public async finalize(reason: RecordingEndReason, notify: boolean): Promise<RecordingStatus> {
    const active = this.active;
    if (!active) return this.status();
    this.stopTimers(active);
    this.stopHelper(active);
    try {
      await this.flushPendingText(active);
    } catch {
      // keep finalizing
    }
    await active.chain.catch(() => undefined);
    const endedAt = new Date().toISOString();
    active.session.endedAt = endedAt;
    active.session.endReason = reason;
    active.session.eventCount = active.seq;
    active.session.screenshots = [...active.screenshots];
    writeUtf8NoBomAtomic(active.metadataPath, `${JSON.stringify(active.session, null, 2)}\n`);
    const last: LastSession = {
      id: active.id,
      dir: active.dir,
      eventsPath: active.eventsPath,
      metadataPath: active.metadataPath,
      sessionId: active.ownerSessionId,
      startedAt: active.session.startedAt,
      endedAt,
      maxDurationSeconds: active.session.maxDurationSeconds,
      screenshotMode: active.session.screenshotMode,
      endReason: reason,
      eventCount: active.seq,
    };
    this.last = last;
    this.active = null;
    this.emitState();
    if (notify && active.ownerSessionId) {
      try {
        this.opts.onContinue?.({
          sessionId: active.ownerSessionId,
          message: reason === 'cancelled' ? RECORDING_CANCELLED_MESSAGE : RECORDING_DONE_MESSAGE,
          recordingId: active.id,
          mode: reason === 'cancelled' ? 'cancelled' : 'kept',
        });
      } catch {
        // a failed continuation must not lose the saved recording
      }
    }
    return this.toolStatusFromLast(last);
  }

  public stop(reason: 'stopped' | 'cancelled', notify: boolean): Promise<RecordingStatus> {
    return this.finalize(reason, notify);
  }

  public createSkillFromRecording(body: Record<string, unknown>): { ok: true; skill: unknown } {
    const name = String(body.name ?? '').trim();
    const description = String(body.description ?? '').trim();
    const bodyText = String(body.body ?? '').trim();
    if (!name) throw new Error('Skill name is required');
    if (!description) throw new Error('Skill description is required');
    if (!bodyText) throw new Error('Skill body is required');
    const allowedTools = Array.isArray(body.allowed_tools)
      ? body.allowed_tools.map(String).filter(Boolean)
      : Array.isArray(body.allowedTools)
        ? body.allowedTools.map(String).filter(Boolean)
        : undefined;
    const skill = this.opts.createSkill({
      name,
      description,
      body: bodyText,
      ...(allowedTools && allowedTools.length ? { allowedTools } : {}),
    });
    return { ok: true, skill };
  }

  /** Reads a finished recording's events (used by tests and diagnostics). */
  public readEvents(sessionDir: string): RecordedEvent[] {
    const file = path.join(sessionDir, 'events.jsonl');
    if (!fs.existsSync(file)) return [];
    return fs
      .readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line) as RecordedEvent);
  }

  public async dispose(): Promise<void> {
    this.disposed = true;
    if (this.active) await this.finalize('cancelled', false).catch(() => undefined);
    const server = this.server;
    this.server = null;
    this.port = null;
    this.starting = null;
    if (server) {
      await new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      });
    }
  }
}

export { RECORDING_SCREENSHOT_MODES };
