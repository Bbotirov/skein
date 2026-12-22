import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, AlertTriangle, ListPlus, Loader2, RotateCw, Stethoscope, TerminalSquare } from 'lucide-react';
import type { EngineStatusDto } from '../../shared/ipc';
import { RIGHT_DOCK_MIN_WIDTH, SNAP_WIDTH, useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';

export type StatusPillState = 'down' | 'restarting' | 'busy' | 'idle';

export interface StatusPillSummary {
  state: StatusPillState;
  running: number;
  queued: number;
  processes: number;
}

export function summarizeStatus(
  tasks: Array<{ status: string; queuedPrompts: unknown[] }>,
  processes: Array<{ status: string }>,
  engine: Pick<EngineStatusDto, 'supervisor'> | null,
): StatusPillSummary {
  const running = tasks.filter((t) => t.status === 'running' || t.status === 'waiting').length;
  const queued = tasks.reduce((n, t) => n + t.queuedPrompts.length, 0);
  const liveProcesses = processes.filter((p) => p.status === 'running').length;
  let state: StatusPillState = 'idle';
  if (engine?.supervisor === 'down') state = 'down';
  else if (engine?.supervisor === 'restarting') state = 'restarting';
  else if (running > 0 || queued > 0 || liveProcesses > 0) state = 'busy';
  return { state, running, queued, processes: liveProcesses };
}

/** Titlebar pill: what is running, what is queued, background processes and the engine's health. */
export function TitleBarStatusPill() {
  const { t } = useTranslation();
  const tasks = useSessionStore((s) => s.tasks);
  const processes = useSessionStore((s) => s.backgroundProcesses);
  const clearQueue = useSessionStore((s) => s.clearQueue);
  const setActiveTaskId = useSessionStore((s) => s.setActiveTaskId);
  const navigate = useAppStore((s) => s.navigate);
  const pushToast = useAppStore((s) => s.pushToast);
  const [engine, setEngine] = useState<EngineStatusDto | null>(null);
  const [open, setOpen] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!window.qoder?.engine?.getStatus) return undefined;
    void window.qoder.engine.getStatus().then(setEngine).catch(() => undefined);
    return window.qoder.engine.onStateChanged?.(setEngine);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const pop = popRef.current;
    const focusables = () => Array.from(pop?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []);
    const timer = window.setTimeout(() => focusables()[0]?.focus(), 0);
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (e.key !== 'Tab') return;
      const list = focusables();
      if (list.length === 0) return;
      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !pop?.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !pop?.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const windowWidth = useAppStore((state) => state.windowWidth);
  const summary = summarizeStatus(tasks, processes, engine);
  const activeTasks = tasks.filter((x) => x.status === 'running' || x.status === 'waiting' || x.queuedPrompts.length > 0);

  const label =
    summary.state === 'down'
      ? t('s25.statusPill.engineDown')
      : summary.state === 'restarting'
        ? t('s25.statusPill.engineRestarting')
        : summary.state === 'busy'
          ? [
              summary.running > 0 ? t('s25.statusPill.running', { count: summary.running }) : null,
              summary.queued > 0 ? t('s25.statusPill.queued', { count: summary.queued }) : null,
              summary.processes > 0 ? t('s25.statusPill.processes', { count: summary.processes }) : null,
            ]
              .filter(Boolean)
              .join(' · ')
          : t('s25.statusPill.ready');
  const showCountOnly = windowWidth < SNAP_WIDTH && summary.state === 'busy';
  const activeCount = summary.running + summary.queued + summary.processes;

  const icon =
    summary.state === 'down' ? (
      <AlertTriangle size={12} aria-hidden="true" />
    ) : summary.state === 'restarting' || summary.running > 0 ? (
      <Loader2 size={12} className="spin" aria-hidden="true" />
    ) : (
      <Activity size={12} aria-hidden="true" />
    );

  const restartEngine = async () => {
    if (!window.qoder?.engine?.restart) return;
    setRestarting(true);
    try {
      setEngine(await window.qoder.engine.restart());
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setRestarting(false);
    }
  };

  return (
    <div className="status-pill-wrap titlebar-interactive" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="status-pill"
        data-testid="titlebar-status-pill"
        data-state={summary.state}
        data-running={summary.running}
        data-queued={summary.queued}
        data-processes={summary.processes}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t('s25.statusPill.aria', { status: label })}
        title={showCountOnly ? label : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        {icon}
        <span>{showCountOnly ? activeCount : label}</span>
      </button>
      {open && (
        <div ref={popRef} className="menu-popup status-pill-pop" role="dialog" aria-label={t('s25.statusPill.title')} data-testid="titlebar-status-pop">
          <div className="status-pill-section">
            <div className="status-pill-heading">{t('s25.statusPill.tasks')}</div>
            {activeTasks.length === 0 ? (
              <div className="status-pill-empty">{t('s25.statusPill.noTasks')}</div>
            ) : (
              activeTasks.map((task) => (
                <div key={task.id} className="status-pill-row">
                  <button
                    type="button"
                    className="status-pill-task"
                    data-testid="status-pill-task"
                    data-task-id={task.id}
                    onClick={() => {
                      setOpen(false);
                      setActiveTaskId(task.id);
                      navigate('chat', { taskId: task.id });
                    }}
                  >
                    <span className={`status-dot status-dot-${task.status}`} aria-hidden />
                    <span className="status-pill-task-title">{task.title || t('s25.statusPill.untitled')}</span>
                    <span className="status-pill-task-state">
                      {task.status === 'waiting'
                        ? t('s25.statusPill.waiting')
                        : task.status === 'running'
                          ? t('s25.statusPill.working')
                          : t('s25.statusPill.idle')}
                    </span>
                  </button>
                  {task.queuedPrompts.length > 0 && (
                    <button
                      type="button"
                      className="status-pill-queue"
                      data-testid="status-pill-clear-queue"
                      title={t('s25.statusPill.clearQueue')}
                      onClick={() => clearQueue(task.id)}
                    >
                      <ListPlus size={12} />
                      {t('s25.statusPill.queued', { count: task.queuedPrompts.length })} ×
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
          <div className="status-pill-section">
            <div className="status-pill-heading">{t('s25.statusPill.engine')}</div>
            <div className="status-pill-engine" data-testid="status-pill-engine" data-supervisor={engine?.supervisor ?? 'unknown'}>
              <span className={`status-dot status-dot-engine-${engine?.supervisor ?? 'unknown'}`} aria-hidden />
              <span>{t(`s25.statusPill.supervisor.${engine?.supervisor ?? 'unknown'}`)}</span>
              {typeof engine?.restarts === 'number' && engine.restarts > 0 && (
                <span className="status-pill-muted">{t('s25.statusPill.restarts', { count: engine.restarts })}</span>
              )}
            </div>
            {engine?.lastError && <div className="status-pill-error">{engine.lastError}</div>}
            <div className="status-pill-actions">
              {engine?.canRestart && (
                <button type="button" data-testid="status-pill-restart" disabled={restarting} onClick={() => void restartEngine()}>
                  <RotateCw size={12} className={restarting ? 'spin' : undefined} />
                  {t('s25.statusPill.restart')}
                </button>
              )}
              {summary.processes > 0 && (
                <button
                  type="button"
                  data-testid="status-pill-processes"
                  onClick={() => {
                    setOpen(false);
                    const proc = processes.find((p) => p.status === 'running');
                    if (!proc) return;
                    const app = useAppStore.getState();
                    setActiveTaskId(proc.sessionId);
                    navigate('chat', { taskId: proc.sessionId });
                    if (app.windowWidth < RIGHT_DOCK_MIN_WIDTH) app.setRightDockDrawerOpen(true);
                    else app.setRightDockOpen(true);
                    app.setRightDockExpandedProcessId(proc.id);
                  }}
                >
                  <TerminalSquare size={12} />
                  {t('s25.statusPill.processes', { count: summary.processes })}
                </button>
              )}
              <button
                type="button"
                data-testid="status-pill-diagnostics"
                onClick={() => {
                  setOpen(false);
                  navigate('settings', { settingsTab: 'agent' });
                }}
              >
                <Stethoscope size={12} />
                {t('s25.statusPill.diagnostics')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
