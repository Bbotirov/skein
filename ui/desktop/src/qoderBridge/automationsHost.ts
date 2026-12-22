import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCronExpression,
  type AutomationCreateInput,
  type AutomationRecord,
  type AutomationRunLog,
  type AutomationsSnapshot,
  type AutomationUpdateInput,
} from '../shared/automations';
import { changedFiles, describeFiles, scanFolder, type FolderScan } from './folderWatch';
import { describeCron, nextCronRun, parseCron } from './cron';
import { writeUtf8NoBom } from './providerConfig';

export interface AutomationRunResult {
  sessionId: string;
  summary?: string;
}

export type AutomationRunner = (
  automation: AutomationRecord,
  trigger: AutomationRunLog['trigger'],
  onSession: (sessionId: string) => void,
  /** S25: aborted on timeout or cancel; the runner must cancel its goose turn. */
  signal: AbortSignal,
) => Promise<AutomationRunResult>;

export interface KeepAwakeController {
  start(): void;
  stop(): void;
  isActive(): boolean;
}

export interface AutomationsHostOptions {
  dataDir: string;
  runner: AutomationRunner;
  onChanged?: (snapshot: AutomationsSnapshot) => void;
  keepAwake?: KeepAwakeController;
  now?: () => Date;
  tickMs?: number;
  runTimeoutMs?: number;
}

interface PersistedState {
  automations: AutomationRecord[];
  history: AutomationRunLog[];
  keepAwake: boolean;
}

const HISTORY_LIMIT = 200;
const DEFAULT_RUN_TIMEOUT_MS = 30 * 60 * 1000;

/** A one-off automation that was due while the app was closed and never ran for that time. */
function missedOnce(a: AutomationRecord): boolean {
  if (!a.runAt) return false;
  const due = new Date(a.runAt).getTime();
  return !a.lastRunAt || new Date(a.lastRunAt).getTime() < due;
}

function scheduleLabel(rec: Pick<AutomationRecord, 'scheduleType' | 'cronExpr' | 'runAt' | 'watchPath'>): string {
  if (rec.scheduleType === 'folder') return `When files change in ${rec.watchPath}`;
  if (rec.scheduleType === 'once') {
    return rec.runAt ? `Once at ${new Date(rec.runAt).toLocaleString()}` : 'Once';
  }
  return describeCron(rec.cronExpr);
}

function requireFolder(folder: string | undefined): void {
  if (!folder || !scanFolder(folder)) throw new Error('Choose an existing folder to watch');
}

export class AutomationsHost {
  private readonly filePath: string;
  private readonly opts: AutomationsHostOptions;
  private state: PersistedState;
  private timer: NodeJS.Timeout | null = null;
  private running = new Set<string>();
  private controllers = new Map<string, AbortController>();
  /** Per folder automation: what its last run knew, and what the previous tick saw. */
  private folders = new Map<string, { path: string; known: FolderScan; last: FolderScan }>();

  constructor(opts: AutomationsHostOptions) {
    this.opts = opts;
    this.filePath = path.join(opts.dataDir, 'automations', 'automations.json');
    this.state = this.load();
  }

  private now(): Date {
    return this.opts.now ? this.opts.now() : new Date();
  }

  private load(): PersistedState {
    let state: PersistedState = { automations: [], history: [], keepAwake: false };
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<PersistedState>;
        state = {
          automations: Array.isArray(raw.automations) ? raw.automations : [],
          history: Array.isArray(raw.history) ? raw.history : [],
          keepAwake: raw.keepAwake === true,
        };
      }
    } catch {
      state = { automations: [], history: [], keepAwake: false };
    }
    const nowIso = this.now().toISOString();
    for (const h of state.history) {
      if (h.status === 'running') {
        h.status = 'error';
        h.finishedAt = nowIso;
        h.error = 'Interrupted: application was closed during the run';
      }
    }
    for (const a of state.automations) {
      if (a.lastStatus === 'running') a.lastStatus = 'error';
      a.nextRunAt = this.computeNextRun(a);
      // S25 reliability: a one-off run whose time passed while the app was closed runs on the next tick.
      if (a.enabled && a.scheduleType === 'once' && a.runAt && !a.nextRunAt && missedOnce(a)) {
        a.nextRunAt = nowIso;
        a.catchUp = true;
      }
    }
    return state;
  }

  private persist(): void {
    const tmp = `${this.filePath}.tmp-${process.pid}`;
    writeUtf8NoBom(tmp, `${JSON.stringify(this.state, null, 2)}\n`);
    fs.renameSync(tmp, this.filePath);
  }

  private changed(): void {
    this.persist();
    this.syncKeepAwake();
    this.opts.onChanged?.(this.snapshot());
  }

  private syncKeepAwake(): void {
    const ctl = this.opts.keepAwake;
    if (!ctl) return;
    const want = this.state.keepAwake && this.state.automations.some((a) => a.enabled);
    if (want && !ctl.isActive()) ctl.start();
    if (!want && ctl.isActive()) ctl.stop();
  }

  public snapshot(): AutomationsSnapshot {
    return {
      automations: this.state.automations.map((a) => ({ ...a })),
      history: this.state.history.map((h) => ({ ...h })),
      keepAwake: this.state.keepAwake,
      keepAwakeActive: this.opts.keepAwake?.isActive() ?? false,
    };
  }

  private computeNextRun(a: AutomationRecord, after: Date = this.now()): string | null {
    if (!a.enabled) return null;
    if (a.expiresAt && new Date(a.expiresAt).getTime() <= after.getTime()) return null;
    if (a.scheduleType === 'folder') return null;
    if (a.scheduleType === 'once') {
      if (!a.runAt) return null;
      return new Date(a.runAt).getTime() > after.getTime() ? a.runAt : null;
    }
    const next = nextCronRun(a.cronExpr, after);
    if (!next) return null;
    if (a.expiresAt && next.getTime() > new Date(a.expiresAt).getTime()) return null;
    return next.toISOString();
  }

  private resolveCron(input: {
    scheduleType: AutomationRecord['scheduleType'];
    timeOfDay?: string;
    weekday?: number;
    cronExpr?: string;
    intervalMinutes?: number;
  }): string {
    if (input.scheduleType === 'once' || input.scheduleType === 'folder') return '';
    const cron = buildCronExpression(input);
    parseCron(cron);
    return cron;
  }

  public create(input: AutomationCreateInput): AutomationRecord {
    const name = input.name.trim();
    const prompt = input.prompt.trim();
    if (!name) throw new Error('Automation name is required');
    if (!prompt) throw new Error('Automation prompt is required');
    if (input.scheduleType === 'once' && !input.runAt) {
      throw new Error('One-time automation requires a run time');
    }
    if (input.scheduleType === 'folder') requireFolder(input.watchPath);
    const cronExpr = this.resolveCron(input);
    const nowIso = this.now().toISOString();
    const rec: AutomationRecord = {
      id: `auto-${crypto.randomUUID()}`,
      name,
      prompt,
      scheduleType: input.scheduleType,
      scheduleLabel: '',
      cronExpr,
      intervalMinutes: input.intervalMinutes ?? 1,
      runAt: input.runAt ?? null,
      timeOfDay: input.timeOfDay ?? '09:00',
      weekday: input.weekday ?? 1,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'local',
      workspaceId: input.workspaceId ?? null,
      cwd: input.cwd ?? '',
      modelId: input.modelId ?? '',
      taskOutput: input.taskOutput ?? 'independent',
      executionAuthorized: input.executionAuthorized ?? false,
      expiresAt: input.expiresAt ?? null,
      enabled: input.enabled ?? true,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastRunAt: null,
      nextRunAt: null,
      lastStatus: 'idle',
      mergedSessionId: null,
      runCount: 0,
      ...(input.watchPath ? { watchPath: input.watchPath } : {}),
    };
    rec.scheduleLabel = scheduleLabel(rec);
    rec.nextRunAt = this.computeNextRun(rec);
    this.state.automations = [rec, ...this.state.automations];
    this.changed();
    return { ...rec };
  }

  public update(id: string, patch: AutomationUpdateInput): AutomationRecord | null {
    const idx = this.state.automations.findIndex((a) => a.id === id);
    if (idx < 0) return null;
    const prev = this.state.automations[idx];
    const merged: AutomationRecord = {
      ...prev,
      ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)),
      updatedAt: this.now().toISOString(),
    } as AutomationRecord;
    if (merged.scheduleType === 'folder' && ('watchPath' in patch || 'scheduleType' in patch)) requireFolder(merged.watchPath);
    // Paused or edited: files that changed meanwhile are not news when it runs again.
    this.folders.delete(id);
    const scheduleTouched = ['scheduleType', 'timeOfDay', 'weekday', 'cronExpr', 'intervalMinutes'].some(
      (k) => k in patch,
    );
    if (scheduleTouched) {
      merged.cronExpr = this.resolveCron({
        scheduleType: merged.scheduleType,
        timeOfDay: merged.timeOfDay,
        weekday: merged.weekday,
        cronExpr: patch.cronExpr ?? merged.cronExpr,
        intervalMinutes: merged.intervalMinutes,
      });
    }
    merged.scheduleLabel = scheduleLabel(merged);
    merged.nextRunAt = this.computeNextRun(merged);
    this.state.automations[idx] = merged;
    this.changed();
    return { ...merged };
  }

  public delete(id: string): boolean {
    const before = this.state.automations.length;
    this.state.automations = this.state.automations.filter((a) => a.id !== id);
    this.folders.delete(id);
    if (this.state.automations.length === before) return false;
    this.changed();
    return true;
  }

  public setKeepAwake(enabled: boolean): AutomationsSnapshot {
    this.state.keepAwake = enabled;
    this.changed();
    return this.snapshot();
  }

  public isRunning(id: string): boolean {
    return this.running.has(id);
  }

  /** S25: cancels a running automation; its goose turn is cancelled by the runner. */
  public cancel(id: string): boolean {
    const c = this.controllers.get(id);
    if (!c) return false;
    c.abort(new Error('Run cancelled by the user'));
    return true;
  }

  public async runNow(id: string): Promise<{ ok: boolean; sessionId?: string; error?: string }> {
    const auto = this.state.automations.find((a) => a.id === id);
    if (!auto) return { ok: false, error: 'Automation not found' };
    if (this.running.has(id)) return { ok: false, error: 'Automation is already running' };
    const log = await this.execute(auto, 'manual');
    return log.status === 'success'
      ? { ok: true, sessionId: log.sessionId }
      : { ok: false, sessionId: log.sessionId || undefined, error: log.error };
  }

  private async execute(
    auto: AutomationRecord,
    trigger: AutomationRunLog['trigger'],
    files: string[] = [],
  ): Promise<AutomationRunLog> {
    const started = this.now();
    const log: AutomationRunLog = {
      id: `run-${crypto.randomUUID()}`,
      automationId: auto.id,
      automationName: auto.name,
      sessionId: '',
      trigger,
      status: 'running',
      startedAt: started.toISOString(),
      finishedAt: null,
      durationMs: null,
    };
    this.state.history = [log, ...this.state.history].slice(0, HISTORY_LIMIT);
    auto.lastStatus = 'running';
    auto.lastRunAt = log.startedAt;
    this.changed();

    this.running.add(auto.id);
    if (auto.catchUp) {
      log.catchUp = true;
      delete auto.catchUp;
    }

    const timeoutMs = this.opts.runTimeoutMs ?? DEFAULT_RUN_TIMEOUT_MS;
    let timeoutHandle: NodeJS.Timeout | null = null;
    let timedOut = false;
    const controller = new AbortController();
    this.controllers.set(auto.id, controller);
    try {
      const result = await Promise.race([
        this.opts.runner(
          files.length ? { ...auto, prompt: `${auto.prompt}\n\n${describeFiles(auto.watchPath!, files)}` } : auto,
          trigger,
          (sessionId) => {
            log.sessionId = sessionId;
            if (auto.taskOutput === 'merged') auto.mergedSessionId = sessionId;
            this.changed();
          },
          controller.signal,
        ),
        new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => {
            timedOut = true;
            const err = new Error(`Run timed out after ${Math.round(timeoutMs / 1000)}s`);
            controller.abort(err);
            reject(err);
          }, timeoutMs);
          controller.signal.addEventListener('abort', () => reject(controller.signal.reason ?? new Error('Run cancelled')), { once: true });
        }),
      ]);
      log.sessionId = result.sessionId;
      log.status = 'success';
      if (result.summary) log.summary = result.summary.trim().slice(0, 240);
      auto.lastStatus = 'success';
      delete auto.lastError;
      if (auto.taskOutput === 'merged') auto.mergedSessionId = result.sessionId;
    } catch (err) {
      // Cancel in Automations, Stop in the task or on the pet card: the run is cancelled, not failed
      const cancelled = !timedOut && (controller.signal.aborted || (err instanceof Error && err.name === 'AutomationCancelled'));
      log.status = cancelled ? 'cancelled' : 'error';
      log.error = err instanceof Error ? err.message : String(err);
      auto.lastStatus = log.status;
      if (cancelled) delete auto.lastError;
      else auto.lastError = log.error;
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      this.controllers.delete(auto.id);
      const finished = this.now();
      log.finishedAt = finished.toISOString();
      log.durationMs = finished.getTime() - started.getTime();
      auto.runCount += 1;
      if (auto.scheduleType === 'once' && trigger === 'schedule') auto.enabled = false;
      auto.nextRunAt = this.computeNextRun(auto);
      this.running.delete(auto.id);
      this.folders.delete(auto.id);
      if (this.state.automations.some((a) => a.id === auto.id)) {
        this.changed();
      } else {
        this.persist();
        this.opts.onChanged?.(this.snapshot());
      }
    }
    return log;
  }

  /** Files that changed since the last run and stayed the same for one tick, so a copy in progress is not picked up. */
  private settledChanges(auto: AutomationRecord): string[] {
    const folder = auto.watchPath ?? '';
    const now = scanFolder(folder);
    if (!now) return [];
    const seen = this.folders.get(auto.id);
    if (!seen || seen.path !== folder) {
      this.folders.set(auto.id, { path: folder, known: now, last: now });
      return [];
    }
    const settled = changedFiles(seen.last, now).length === 0;
    seen.last = now;
    return settled ? changedFiles(seen.known, now) : [];
  }

  /** Fires every automation whose nextRunAt is due. Exposed for tests. */
  public tick(): Promise<void>[] {
    const now = this.now();
    const fired: Promise<void>[] = [];
    let touched = false;
    for (const auto of this.state.automations) {
      if (!auto.enabled) continue;
      if (auto.expiresAt && new Date(auto.expiresAt).getTime() <= now.getTime()) {
        auto.enabled = false;
        auto.nextRunAt = null;
        touched = true;
        continue;
      }
      if (auto.scheduleType === 'folder') {
        const files = this.running.has(auto.id) ? [] : this.settledChanges(auto);
        if (files.length) fired.push(this.execute(auto, 'folder', files).then(() => undefined));
        continue;
      }
      if (!auto.nextRunAt || new Date(auto.nextRunAt).getTime() > now.getTime()) continue;
      if (this.running.has(auto.id)) {
        auto.nextRunAt = this.computeNextRun(auto, now);
        touched = true;
        continue;
      }
      auto.nextRunAt = this.computeNextRun(auto, now);
      fired.push(this.execute(auto, 'schedule').then(() => undefined));
    }
    if (touched) this.changed();
    return fired;
  }

  public start(): void {
    if (this.timer) return;
    this.syncKeepAwake();
    this.timer = setInterval(() => {
      void Promise.all(this.tick()).catch(() => undefined);
    }, this.opts.tickMs ?? 5000);
    this.timer.unref?.();
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.opts.keepAwake?.isActive()) this.opts.keepAwake.stop();
  }
}
