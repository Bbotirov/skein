import { confirmDialog } from './ui/ConfirmDialog';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Terminal,
  ArrowUpRight,
  ExternalLink,
  CircleX,
  Eye,
  Feather,
  Globe,
  X,
  PanelRight,
  MessageSquareText,
  ChevronsDownUp,
  ChevronsUpDown,
} from 'lucide-react';
import { usePreviewStore } from '../store/previewStore';
import { useBrowserStore } from '../store/browserStore';
import { PreviewPanel } from './dock/PreviewPanel';
import { BrowserPanel } from './dock/BrowserPanel';
import type { McpServerStatus } from '../../shared/mcp';
import type { FeedSectionKey } from '../../shared/settings';
import type { TranscriptMessage } from '../../shared/chat';
import { RIGHT_DOCK_MIN_WIDTH, useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { useSettingsStore } from '../store/settingsStore';
import { resolveSubagentView, subagentDurationSec, useSubagentStore } from '../store/subagentStore';
import { collectSubagentTools } from './transcript/subagentGrouping';
import { pickSubagentColor, subagentColorsForMessages, subagentGradient, type SubagentColor } from './transcript/subagentColors';
import { subagentDisplayName, subagentTaskTitle } from './transcript/SubagentCard';
import { SubagentModelBadge } from './transcript/SubagentModelBadge';
import {
  ArtifactsSection,
  RecapCard,
  RecapSection,
  formatClock,
  SkillsMcpSection,
  SourcesSection,
  useTaskRecap,
  WebReadingSection,
  GoalDockRow,
} from './dock/DockSections';
import { useGoalStore, useTaskGoal } from '../store/goalStore';
import { useSideTasksStore } from '../store/sideTasksStore';
import { isSideTaskExpired, sideTasksOfParent } from '../../shared/sideTasks';
import { cleanupExpiredSideTasks, closeAllSideTasks, reopenSideTask } from '../utils/sideTaskActions';
import { recapSummaryLines, type TaskRecap } from '../../shared/recap';
import type { TaskGoal } from '../../shared/goal';

const EMPTY_MESSAGES: TranscriptMessage[] = [];
const DOCK_COLLAPSED_KEY = 'skein.ui.dock.collapsed';
const DOCK_SECTION_KEYS = ['recap', 'processes', 'subagents', 'sideTasks', 'todos', 'skills', 'artifact', 'web', 'source'];
function readDockCollapsed(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(DOCK_COLLAPSED_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 100) / 10;
  if (s < 60) return `${s.toFixed(1)} s`;
  return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

export { RIGHT_DOCK_MIN_WIDTH };

/** Narrow window: the dock is hidden, the recap stays reachable as an icon with the summary as its tooltip. */
function CollapsedRecap({ recap, goal }: { recap: TaskRecap; goal: TaskGoal | null }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const summary = recapSummaryLines(recap);
  const tooltip = `${t('dock.recapUpdated', { time: formatClock(recap.updatedAt) })}\n${summary.join('\n')}`;
  return (
    <div className="recap-collapsed" data-testid="recap-collapsed">
      <button
        type="button"
        className="titlebar-icon-btn"
        data-testid="recap-collapsed-btn"
        aria-expanded={open}
        aria-label={t('dock.recapShow')}
        title={tooltip}
        onClick={() => setOpen((v) => !v)}
      >
        <Feather size={15} />
      </button>
      {open && (
        <div className="recap-collapsed-pop" data-testid="right-dock-recap" data-recap-source={recap.source}>
          <RecapCard recap={recap} goal={goal} summary={summary} />
        </div>
      )}
    </div>
  );
}

/** S20-C: narrow window — the preview is an icon; it floats over the chat when open. */
export function CollapsedPreview() {
  const { t } = useTranslation();
  const floatingOpen = usePreviewStore((s) => s.floatingOpen);
  const setFloatingOpen = usePreviewStore((s) => s.setFloatingOpen);
  return (
    <>
      <button
        type="button"
        className="titlebar-icon-btn"
        data-testid="preview-collapsed-btn"
        aria-expanded={floatingOpen}
        aria-label={t('preview.collapsed')}
        title={t('preview.collapsed')}
        onClick={() => {
          useAppStore.getState().setActiveDockSurface('preview');
          setFloatingOpen(!floatingOpen);
        }}
      >
        <Eye size={15} />
      </button>
      {floatingOpen && <PreviewPanel floating />}
    </>
  );
}

/** S21-A: narrow window — the built-in browser collapses to an icon and floats over the chat when open. */
export function CollapsedBrowser() {
  const { t } = useTranslation();
  const floatingOpen = useBrowserStore((s) => s.floatingOpen);
  const setFloatingOpen = useBrowserStore((s) => s.setFloatingOpen);
  const agentBusy = useBrowserStore((s) => s.agentBusy);
  return (
    <>
      <button
        type="button"
        className="titlebar-icon-btn"
        data-testid="browser-collapsed-btn"
        data-active={floatingOpen}
        aria-expanded={floatingOpen}
        aria-label={t('browser.collapsed')}
        title={t('browser.collapsed')}
        onClick={() => setFloatingOpen(!floatingOpen)}
      >
        <Globe size={15} />
        {agentBusy && <span className="br-collapsed-dot" aria-hidden />}
      </button>
      {floatingOpen && <BrowserPanel floating />}
    </>
  );
}

/** S29-K3: non-chat views keep the dock as a column down to the snap tier so it never covers Home controls. */
export function shouldFloatDockSurface(inline: boolean, windowWidth: number): boolean {
  if (inline && windowWidth >= 780) return false;
  return windowWidth < RIGHT_DOCK_MIN_WIDTH;
}

/** S21-A: unified dock surface slot for Preview and Built-in Browser outside the chat. */
export function DockSurfaceSlot({ inline = false }: { inline?: boolean } = {}) {
  const windowWidth = useAppStore((s) => s.windowWidth);
  const activeSurface = useAppStore((s) => s.activeDockSurface);
  const previewOpen = usePreviewStore((s) => s.open);
  const previewModal = useSettingsStore((s) => s.settings.taskRuntime.defaultArtifactLocation === 'modal');
  const previewInDock = previewOpen && !previewModal;
  const browserOpen = useBrowserStore((s) => s.open);

  const surface =
    activeSurface === 'browser'
      ? browserOpen
        ? 'browser'
        : previewInDock
          ? 'preview'
          : null
      : previewInDock
        ? 'preview'
        : browserOpen
          ? 'browser'
          : null;

  if (!surface) return null;
  if (shouldFloatDockSurface(inline, windowWidth)) {
    return (
      <div className="recap-collapsed" style={{ flexDirection: 'column', alignItems: 'center', gap: 6 }}>
        {surface === 'browser' ? <CollapsedBrowser /> : <CollapsedPreview />}
        {surface === 'browser' && previewInDock ? <CollapsedPreview /> : null}
        {surface === 'preview' && browserOpen ? <CollapsedBrowser /> : null}
      </div>
    );
  }
  return surface === 'browser' ? <BrowserPanel /> : <PreviewPanel />;
}

/** Preview outside the chat (New task, Automations…): kept for backward-compatibility, delegates to DockSurfaceSlot. */
export function PreviewSlot() {
  return <DockSurfaceSlot />;
}

export const RightDock: React.FC = () => {
  const { t } = useTranslation();
  const rightDockOpen = useAppStore((s) => s.rightDockOpen);
  const rightDockWidth = useAppStore((s) => s.rightDockWidth);
  const setRightDockWidth = useAppStore((s) => s.setRightDockWidth);
  const windowWidth = useAppStore((s) => s.windowWidth);
  const expandedProcessId = useAppStore((s) => s.rightDockExpandedProcessId);
  const setExpandedProcessId = useAppStore((s) => s.setRightDockExpandedProcessId);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const drawerOpen = useAppStore((s) => s.rightDockDrawerOpen);
  const setDrawerOpen = useAppStore((s) => s.setRightDockDrawerOpen);
  const narrow = windowWidth < RIGHT_DOCK_MIN_WIDTH;
  const drawer = narrow && drawerOpen;
  useEffect(() => {
    if (!drawer) return undefined;
    document.querySelector<HTMLElement>('[data-testid="right-dock-drawer-close"]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      const otherDialog = document.querySelector('[role="dialog"][aria-modal="true"]:not([data-testid="right-dock"])');
      if (e.key === 'Escape' && !otherDialog) setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer, setDrawerOpen]);

  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  const backgroundProcesses = useSessionStore((s) => s.backgroundProcesses);
  const killBackgroundProcess = useSessionStore((s) => s.killBackgroundProcess);
  const todosByTask = useSessionStore((s) => s.todosByTask);
  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const activeCwd = workspaces.find((w) => w.id === activeWorkspaceId)?.path;
  const activeTodos = activeTaskId ? todosByTask[activeTaskId] ?? [] : [];
  const activeMessages = useSessionStore(
    (s) => s.tasks.find((task) => task.id === activeTaskId)?.messages,
  );
  const activeTaskCwd = useSessionStore((s) => s.tasks.find((task) => task.id === activeTaskId)?.cwd) || activeCwd;
  const taskMessages = activeMessages ?? EMPTY_MESSAGES;
  const recap = useTaskRecap(activeTaskId);
  const goal = useTaskGoal(activeTaskId);
  const openGoalEditor = useGoalStore((st) => st.openEditor);
  const subagentEntries = useSubagentStore((s) => s.entries);
  const subagentTools = activeMessages ? collectSubagentTools(activeMessages) : [];
  const subagentColors = activeMessages ? subagentColorsForMessages(activeMessages) : new Map<string, SubagentColor>();

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(readDockCollapsed);
  useEffect(() => {
    try {
      localStorage.setItem(DOCK_COLLAPSED_KEY, JSON.stringify(collapsed));
    } catch {
      // storage unavailable: keep the in-memory state
    }
  }, [collapsed]);
  const [dockSubFilter, setDockSubFilter] = useState('');
  const [skillNames, setSkillNames] = useState<string[]>([]);
  const [mcpServers, setMcpServers] = useState<McpServerStatus[]>([]);
  const taskRuntime = useSettingsStore((s) => s.settings.taskRuntime);
  const previewInDock = usePreviewStore((s) => s.open) && taskRuntime.defaultArtifactLocation !== 'modal';
  const browserOpen = useBrowserStore((s) => s.open);
  const activeDockSurface = useAppStore((s) => s.activeDockSurface);
  const activeSurface =
    activeDockSurface === 'browser'
      ? browserOpen
        ? 'browser'
        : previewInDock
          ? 'preview'
          : null
      : previewInDock
        ? 'preview'
        : browserOpen
          ? 'browser'
          : null;

  useEffect(() => {
    if (window.qoder?.knowledge) {
      void window.qoder.knowledge
        .listSkills(activeCwd)
        .then((list) => setSkillNames(list.filter((s) => s.enabled).map((s) => s.name)))
        .catch(() => undefined);
    }
    if (window.qoder?.mcp) {
      void window.qoder.mcp
        .list(activeCwd)
        .then((list) => setMcpServers(list))
        .catch(() => undefined);
      return window.qoder.mcp.onStatusChanged((list) => setMcpServers(list));
    }
    return undefined;
  }, [activeCwd, activeTaskId]);
  const taskProcesses = activeTaskId ? backgroundProcesses.filter((p) => p.sessionId === activeTaskId) : [];
  const allTasks = useSessionStore((s) => s.tasks);
  const sideTasks = activeTaskId ? sideTasksOfParent(allTasks, activeTaskId) : [];
  const activeSideId = useSideTasksStore((s) => (activeTaskId ? (s.activeSideTaskByParent[activeTaskId] ?? null) : null));
  const recoverableSideTasks = useSettingsStore((s) => s.settings.experiments.recoverableSideTasks);
  const now = useNow(
    taskProcesses.some((p) => p.status === 'running') ||
      sideTasks.length > 0 ||
      subagentTools.some(({ tool }) => {
        const id = tool.subagent?.subagentSessionId;
        return resolveSubagentView(tool, id ? subagentEntries[id] : undefined).status === 'running';
      }),
  );
  const expiredSideTasks = sideTasks.filter((st) => isSideTaskExpired(st.createdAt, now));

  const isSectionVisible = (key: FeedSectionKey): boolean =>
    taskRuntime.feed?.[key]?.visibility !== 'hidden';
  const recapShown = isSectionVisible('recap') && recap && taskMessages.length > 0;

  // S20-C & S21-A: an open surface (Browser or Preview) takes the dock even when the monitor is off.
  if (activeSurface) {
    if (windowWidth < RIGHT_DOCK_MIN_WIDTH) {
      return (
        <div className="recap-collapsed" style={{ flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          {activeSurface === 'browser' ? <CollapsedBrowser /> : <CollapsedPreview />}
          {activeSurface === 'browser' && previewInDock ? <CollapsedPreview /> : null}
          {activeSurface === 'preview' && browserOpen ? <CollapsedBrowser /> : null}
          {recapShown && recap ? <CollapsedRecap recap={recap} goal={goal ?? null} /> : null}
        </div>
      );
    }
    return activeSurface === 'browser' ? <BrowserPanel /> : <PreviewPanel />;
  }
  if (!rightDockOpen || taskRuntime.taskMonitor.mode === 'off') {
    return null;
  }
  if (narrow && !drawerOpen) {
    return (
      <div className="recap-collapsed" style={{ flexDirection: 'column', alignItems: 'center', gap: 6 }}>
        <button
          type="button"
          className="titlebar-icon-btn"
          data-testid="right-dock-drawer-btn"
          aria-expanded={false}
          aria-label={t('s25.dock.openDrawer')}
          title={t('s25.dock.openDrawer')}
          onClick={() => setDrawerOpen(true)}
        >
          <PanelRight size={15} />
        </button>
        {recapShown && recap ? <CollapsedRecap recap={recap} goal={goal ?? null} /> : null}
      </div>
    );
  }

  const toggleSection = (key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };
  const setAllCollapsed = (value: boolean) => {
    setCollapsed((prev) => {
      const next: Record<string, boolean> = { ...prev };
      for (const key of DOCK_SECTION_KEYS) next[key] = value;
      return next;
    });
  };

  const expandedProcess = taskProcesses.find((p) => p.id === expandedProcessId);
  const durationOf = (p: (typeof backgroundProcesses)[number]) =>
    formatDuration(p.durationMs ?? Math.max(0, now - new Date(p.startedAt).getTime()));
  const statusLabel = (status: (typeof backgroundProcesses)[number]['status']) =>
    status === 'failed'
      ? t('dock.failedBadge')
      : status === 'running'
        ? t('dock.runningBadge')
        : status === 'cancelled'
          ? t('dock.cancelledBadge')
          : t('dock.exitedBadge');
  const stopProcess = async (id: string, command: string) => {
    if (!(await confirmDialog({ title: t('s24.confirm.genericTitle'), body: <span style={{ whiteSpace: 'pre-wrap' }}>{t('dock.stopConfirm', { command })}</span>, confirmLabel: t('s24.confirm.actionStop'), danger: true }))) return;
    killBackgroundProcess(id);
  };

  const drawerProps = drawer
    ? {
        'data-drawer': 'true',
        role: 'dialog',
        'aria-modal': true,
        'aria-label': t('s25.dock.drawer'),
      }
    : {};
  const drawerStyle: React.CSSProperties = drawer
    ? {
        position: 'fixed',
        top: 44,
        right: 0,
        bottom: 0,
        width: 'min(340px, calc(100vw - 56px))',
        zIndex: 60,
        background: 'var(--bg-container)',
        borderLeft: '1px solid var(--border-subtle)',
        boxShadow: '-12px 0 32px rgba(0, 0, 0, 0.35)',
      }
    : {};
  const drawerClose = drawer ? (
    <button
      type="button"
      className="titlebar-icon-btn"
      data-testid="right-dock-drawer-close"
      aria-label={t('s25.dock.closeDrawer')}
      title={t('s25.dock.closeDrawer')}
      style={{ alignSelf: 'flex-end', flexShrink: 0 }}
      onClick={() => setDrawerOpen(false)}
    >
      <X size={15} />
    </button>
  ) : null;

  if (expandedProcess) {
    return (
      <aside
        {...drawerProps}
        aria-label={t('dock.backgroundProcesses')}
        style={{
          ...drawerStyle,
          width: 360,
          borderLeft: '1px solid var(--border-subtle)',
          background: 'var(--bg-container)',
          display: 'flex',
          flexDirection: 'column',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            height: 44,
            padding: '0 14px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 600 }}>{t('dock.backgroundProcesses')}</span>
          <button
            type="button"
            className="titlebar-icon-btn"
            aria-label={t('s28.dock.closeLogs')}
            title={t('s28.dock.closeLogs')}
            onClick={() => setExpandedProcessId(null)}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, flex: 1, minHeight: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {expandedProcess.command}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>{expandedProcess.kind === 'background' ? t('s25.processes.background') : expandedProcess.toolName}</span>
                {expandedProcess.pid ? <span data-testid="process-detail-pid">PID {expandedProcess.pid}</span> : null}
                <span data-testid="process-detail-duration">{durationOf(expandedProcess)}</span>
                <span
                  data-testid="process-detail-status"
                  style={{
                    color:
                      expandedProcess.status === 'failed'
                        ? 'var(--danger-soft)'
                        : expandedProcess.status === 'running'
                          ? 'var(--ok)'
                          : 'var(--text-secondary)',
                  }}
                >
                  {statusLabel(expandedProcess.status)}
                </span>
              </div>
            </div>
            {expandedProcess.status === 'running' && (
              <button
                type="button"
                className="qv-btn"
                style={{ color: 'var(--danger-soft)', height: 26 }}
                data-testid="process-detail-stop"
                onClick={() => stopProcess(expandedProcess.id, expandedProcess.command)}
              >
                {t('dock.killProcess')}
              </button>
            )}
          </div>

          <pre
            className="selectable-text"
            style={{
              flex: 1,
              margin: 0,
              padding: 12,
              borderRadius: 8,
              background: 'var(--bg-code)',
              border: '1px solid var(--border-subtle)',
              fontFamily: 'var(--font-mono)',
              fontSize: 12,
              lineHeight: 1.5,
              color: 'var(--text-secondary)',
              overflow: 'auto',
              whiteSpace: 'pre-wrap',
            }}
          >
            {expandedProcess.output || t('dock.noOutput')}
          </pre>
        </div>
      </aside>
    );
  }

  const startDockResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = rightDockWidth;
    const onMove = (ev: PointerEvent) => setRightDockWidth(startW + (startX - ev.clientX));
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <aside
      data-testid="right-dock"
      data-monitor-mode={taskRuntime.taskMonitor.mode}
      {...drawerProps}
      aria-label={t('s28.dock.overview')}
      style={{
        position: drawer ? 'fixed' : 'relative',
        ...drawerStyle,
        width: drawer ? 300 : rightDockWidth,
        boxShadow:
          taskRuntime.taskMonitor.mode === 'floating' ? '-8px 0 24px rgba(0, 0, 0, 0.28)' : undefined,
        padding: '10px 16px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        overflowY: 'auto',
        flexShrink: 0,
      }}
    >
      {!drawer && (
        <div
          className="qv-dock-resizer"
          data-testid="right-dock-resize"
          role="separator"
          aria-orientation="vertical"
          tabIndex={0}
          aria-label={t('s28.dock.resize')}
          aria-valuemin={260}
          aria-valuemax={560}
          aria-valuenow={rightDockWidth}
          onPointerDown={startDockResize}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              setRightDockWidth(rightDockWidth + 16);
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              setRightDockWidth(rightDockWidth - 16);
            } else if (e.key === 'Home') {
              e.preventDefault();
              setRightDockWidth(260);
            } else if (e.key === 'End') {
              e.preventDefault();
              setRightDockWidth(560);
            }
          }}
        />
      )}
      {drawerClose}
      <div className="dock-header">
        <span className="s28-group-title">{t('s28.dock.overview')}</span>
        <div className="dock-header-actions">
          <button
            type="button"
            className="titlebar-icon-btn dock-header-btn"
            data-testid="dock-collapse-all"
            aria-label={t('s28.common.collapseAll')}
            title={t('s28.common.collapseAll')}
            onClick={() => setAllCollapsed(true)}
          >
            <ChevronsDownUp size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="titlebar-icon-btn dock-header-btn"
            data-testid="dock-expand-all"
            aria-label={t('s28.common.expandAll')}
            title={t('s28.common.expandAll')}
            onClick={() => setAllCollapsed(false)}
          >
            <ChevronsUpDown size={13} aria-hidden="true" />
          </button>
        </div>
      </div>
      {recapShown && recap && (
        <RecapSection recap={recap} goal={goal} collapsed={Boolean(collapsed.recap)} onToggle={() => toggleSection('recap')} />
      )}

      {isSectionVisible('taskGoal') && goal && activeTaskId && <GoalDockRow goal={goal} onOpen={() => openGoalEditor(activeTaskId)} />}

      {/* Background processes */}
      {isSectionVisible('backgroundProcesses') && (
      <section>
        <button
          type="button"
          className="dock-section-toggle"
          aria-expanded={!collapsed.processes}
          aria-controls="dock-processes-body"
          onClick={() => toggleSection('processes')}
        >
          <span>{t('dock.backgroundProcesses')}</span>
        </button>
        <div id="dock-processes-body" hidden={Boolean(collapsed.processes)} className="dock-section-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {taskProcesses.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-faint)' }}>{t('dock.noProcesses')}</div>
            ) : (
              taskProcesses.map((proc) => (
                <div
                  key={proc.id}
                  className="process-item-row"
                  data-testid="process-item"
                  data-process-id={proc.id}
                  data-status={proc.status}
                  title={`${proc.command}\n${statusLabel(proc.status)} · ${durationOf(proc)}`}
                >
                  <button
                    type="button"
                    className="process-item-main"
                    onClick={() => setExpandedProcessId(proc.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setExpandedProcessId(proc.id);
                      }
                    }}
                  >
                    <Terminal size={13} className="process-item-icon" aria-hidden="true" />
                    <span className="process-item-command">{proc.command}</span>
                    <span className="process-item-duration">{durationOf(proc)}</span>
                  </button>
                  {proc.status === 'running' ? (
                    <button
                      type="button"
                      className="process-item-stop"
                      title={t('dock.killProcess')}
                      aria-label={t('dock.killProcess')}
                      data-testid={`process-stop-${proc.id}`}
                      onClick={() => stopProcess(proc.id, proc.command)}
                    >
                      <CircleX size={13} aria-hidden="true" />
                    </button>
                  ) : (
                    <span className="process-item-dot" data-status={proc.status} aria-hidden="true" />
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </section>
      )}

      {/* Subagents */}
      {isSectionVisible('subagents') && subagentTools.length > 0 && (() => {
        const subFilter = dockSubFilter.trim().toLowerCase();
        const visibleSubagents = subFilter
          ? subagentTools.filter(({ tool }) => {
              const id = tool.subagent?.subagentSessionId;
              const view = resolveSubagentView(tool, id ? subagentEntries[id] : undefined);
              const hay = `${subagentTaskTitle(tool, view.activity?.instructions)} ${subagentDisplayName(tool, '')} ${view.status}`.toLowerCase();
              return hay.includes(subFilter);
            })
          : subagentTools;
        return (
        <section data-testid="right-dock-subagents">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 6 }}>
            <button
              type="button"
              className="dock-section-toggle"
              aria-expanded={!collapsed.subagents}
              aria-controls="dock-subagents-body"
              onClick={() => toggleSection('subagents')}
            >
              <span>{t('subagents.section')} ({subagentTools.length})</span>
            </button>
          </div>
          <div id="dock-subagents-body" hidden={Boolean(collapsed.subagents)} className="dock-section-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <input
                type="search"
                className="qv-input"
                data-testid="dock-subagents-search"
                style={{ height: 26, fontSize: 11.5 }}
                placeholder={t('s26.subagentWindow.searchDock')}
                value={dockSubFilter}
                onChange={(e) => setDockSubFilter(e.target.value)}
              />
              {visibleSubagents.map(({ tool, startedAt }) => {
                const id = tool.subagent?.subagentSessionId;
                const view = resolveSubagentView(tool, id ? subagentEntries[id] : undefined);
                const sec = subagentDurationSec(view.activity, now, startedAt);
                const identityColor = pickSubagentColor(subagentColors, tool);
                const identity = identityColor.hex;
                const displayTitle = subagentTaskTitle(tool, view.activity?.instructions) || subagentDisplayName(tool, t('subagents.adHoc'));
                return (
                  <div
                    key={tool.id}
                    data-testid="right-dock-subagent"
                    data-status={view.status}
                    data-subagent-color={identity}
                    data-subagent-gradient={`${identityColor.hex} ${identityColor.to}`}
                    title={subagentTaskTitle(tool, view.activity?.instructions)}
                    style={{
                      padding: '5px 8px 5px 10px',
                      borderRadius: 8,
                      background: `${subagentGradient(identityColor, 'to bottom')} left / 3px 100% no-repeat, var(--bg-raised)`,
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 2,
                      minWidth: 0,
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, minWidth: 0 }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <span
                          data-testid="right-dock-subagent-identity"
                          aria-hidden
                          style={{ width: 8, height: 8, borderRadius: 9999, flexShrink: 0, background: subagentGradient(identityColor) }}
                        />
                        <span style={{ fontSize: 12, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {displayTitle}
                        </span>
                      </span>
                      {id && activeTaskId && (
                        <button
                          type="button"
                          className="icon-btn"
                          data-testid="subagent-open-window-btn"
                          title={t('s26.subagentWindow.openInWindow')}
                          aria-label={t('s26.subagentWindow.openInWindow')}
                          style={{ width: 20, height: 20, flexShrink: 0, color: 'var(--text-muted)' }}
                          onClick={() => void window.qoder?.subagents?.openWindow?.(activeTaskId, id, displayTitle)}
                        >
                          <ExternalLink size={11} />
                        </button>
                      )}
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--text-faint)', paddingLeft: 14, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span
                        aria-hidden
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: 9999,
                          flexShrink: 0,
                          background:
                            view.status === 'running'
                              ? 'var(--accent)'
                              : view.status === 'completed'
                                ? 'var(--ok)'
                                : view.status === 'failed'
                                  ? 'var(--danger)'
                                  : 'var(--text-faint)',
                        }}
                      />
                      {t(`subagents.${view.status}`, { sec })}
                      <span style={{ display: 'inline-flex', gap: 4, minWidth: 0 }}>
                        ·{' '}
                        <SubagentModelBadge
                          parentSessionId={activeTaskId ?? ''}
                          actual={view.activity?.model}
                          declared={tool.subagent?.model}
                          history={id ? subagentEntries[id]?.modelHistory : undefined}
                          testId="right-dock-subagent-model"
                          compact
                        />
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
        );
      })()}

      {/* Side tasks (S22a-C) */}
      {activeTaskId && isSectionVisible('sideChats') && (
        <section data-testid="right-dock-side-tasks" data-count={sideTasks.length}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              data-testid="dock-side-tasks-toggle"
              aria-expanded={!collapsed.sideTasks}
              aria-controls="dock-side-tasks-body"
              onClick={() => toggleSection('sideTasks')}
              style={{ textAlign: 'left', fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <MessageSquareText size={13} />
              <span>{t('s22a.sideTasks.dockTitle')} · {sideTasks.length}</span>
            </button>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                className="qv-btn"
                data-testid="side-tasks-close-all"
                disabled={sideTasks.length === 0}
                title={sideTasks.length === 0 ? t('s22a.sideTasks.closeAllNone') : t('s22a.sideTasks.closeAll')}
                onClick={() => void closeAllSideTasks(activeTaskId, sideTasks)}
                style={{ height: 22, padding: '0 7px', fontSize: 11 }}
              >
                {t('s22a.sideTasks.closeAll')}
              </button>
              <button
                type="button"
                className="qv-btn"
                data-testid="side-tasks-cleanup-expired"
                disabled={expiredSideTasks.length === 0}
                title={expiredSideTasks.length === 0 ? t('s22a.sideTasks.cleanupNone') : t('s22a.sideTasks.cleanupExpired')}
                onClick={() => void cleanupExpiredSideTasks(activeTaskId, expiredSideTasks)}
                style={{ height: 22, padding: '0 7px', fontSize: 11 }}
              >
                {t('s22a.sideTasks.cleanupExpired')}
              </button>
            </span>
          </div>
          <div id="dock-side-tasks-body" hidden={Boolean(collapsed.sideTasks)} className="dock-section-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {sideTasks.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-faint)' }}>{t('s22a.sideTasks.dockEmpty')}</div>
              ) : (
                sideTasks.map((st) => {
                  const expired = isSideTaskExpired(st.createdAt, now);
                  const running = st.status === 'running' || st.status === 'waiting';
                  const isActive = activeSideId === st.id && !st.sideClosed && !expired;
                  return (
                    <div
                      key={st.id}
                      data-testid={`dock-side-task-${st.id}`}
                      data-expired={expired ? 'true' : 'false'}
                      data-closed={st.sideClosed ? 'true' : 'false'}
                      data-running={running ? 'true' : 'false'}
                      data-active={isActive ? 'true' : 'false'}
                      style={{
                        padding: '5px 8px',
                        borderRadius: 8,
                        background: isActive ? 'var(--accent-dim)' : 'var(--bg-raised)',
                        border: `1px solid ${isActive ? 'var(--accent-border, var(--accent))' : 'var(--border-subtle)'}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        minWidth: 0,
                      }}
                    >
                      <button
                        type="button"
                        data-testid={`dock-side-task-open-${st.id}`}
                        disabled={expired}
                        title={
                          expired
                            ? `${st.title} — ${t('s22a.sideTasks.expired')}`
                            : st.sideClosed
                              ? `${st.title}\n${t('s22a.sideTasks.reopen')}`
                              : st.title
                        }
                        onClick={() => {
                          if (expired) return;
                          if (st.sideClosed) void reopenSideTask(activeTaskId, st);
                          else {
                            useSideTasksStore.getState().openSideTask(activeTaskId, st.id);
                            useAppStore.getState().navigate('chat', { taskId: activeTaskId });
                          }
                        }}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'flex-start',
                          gap: 2,
                          minWidth: 0,
                          flex: 1,
                          textAlign: 'left',
                          cursor: expired ? 'not-allowed' : 'pointer',
                          opacity: expired ? 0.65 : 1,
                        }}
                      >
                        <span style={{ fontSize: 12, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
                          {st.title.replace(/^Side:\s*/i, '')}
                        </span>
                        <span style={{ fontSize: 10.5, color: 'var(--text-faint)', display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                          <span
                            aria-hidden
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: 9999,
                              background: expired ? 'var(--danger)' : running ? 'var(--accent)' : st.sideClosed ? 'var(--text-faint)' : 'var(--ok)',
                            }}
                          />
                          {expired
                            ? t('s22a.sideTasks.expired')
                            : running
                              ? t('s22a.sideTasks.running')
                              : st.sideClosed
                                ? t('s22a.sideTasks.closed')
                                : t('s22a.sideTasks.idle')}
                          <span>· {recoverableSideTasks ? t('s22a.sideTasks.recoverable') : t('s22a.sideTasks.temporary')}</span>
                          {st.sideContext && <span title={st.sideContext}>· {st.sideContext}</span>}
                        </span>
                      </button>
                      {st.sideClosed && !expired && (
                        <button
                          type="button"
                          className="qv-btn qv-btn-accent"
                          data-testid={`dock-side-task-reopen-${st.id}`}
                          onClick={() => void reopenSideTask(activeTaskId, st)}
                          style={{ height: 22, padding: '0 7px', fontSize: 11, flexShrink: 0 }}
                        >
                          {t('s22a.sideTasks.reopen')}
                        </button>
                      )}
                      {expired && (
                        <span
                          data-testid={`dock-side-task-expired-${st.id}`}
                          style={{ fontSize: 10.5, padding: '1px 6px', borderRadius: 999, background: 'var(--danger-dim)', color: 'var(--danger-soft)', flexShrink: 0 }}
                        >
                          {t('s22a.sideTasks.expired')}
                        </span>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>
      )}

      {/* Plan / Todos */}
      {isSectionVisible('plan') && activeTodos.length > 0 && (
        <section data-testid="right-dock-todo-panel">
          <button
            type="button"
            className="dock-section-toggle"
            aria-expanded={!collapsed.todos}
            aria-controls="dock-todos-body"
            onClick={() => toggleSection('todos')}
          >
            <span>{t('dock.planTitle')} ({activeTodos.filter((x) => x.status === 'completed').length}/{activeTodos.length})</span>
          </button>
          <div id="dock-todos-body" hidden={Boolean(collapsed.todos)} className="dock-section-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {activeTodos.map((item) => (
                <div
                  key={item.id}
                  style={{
                    fontSize: 12,
                    padding: '4px 8px',
                    borderRadius: 7,
                    background: 'var(--bg-raised)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    color: item.status === 'completed' ? 'var(--text-muted)' : 'var(--text-secondary)',
                    textDecoration: item.status === 'completed' ? 'line-through' : 'none',
                  }}
                >
                  <span
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: 9999,
                      background:
                        item.status === 'completed'
                          ? 'var(--ok)'
                          : item.status === 'in_progress'
                            ? 'var(--accent)'
                            : 'var(--text-faint)',
                      flexShrink: 0,
                    }}
                  />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.content}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Skills & MCP */}
      {isSectionVisible('skillsAndMcp') && (
        <SkillsMcpSection
          messages={taskMessages}
          skillNames={skillNames}
          mcpServers={mcpServers}
          collapsed={Boolean(collapsed.skills)}
          onToggle={() => toggleSection('skills')}
        />
      )}

      {/* Artifact */}
      {isSectionVisible('artifacts') && (
        <ArtifactsSection messages={taskMessages} cwd={activeTaskCwd} taskId={activeTaskId} collapsed={Boolean(collapsed.artifact)} onToggle={() => toggleSection('artifact')} />
      )}

      {/* Web reading */}
      {isSectionVisible('browsedPages') && (
        <WebReadingSection messages={taskMessages} collapsed={Boolean(collapsed.web)} onToggle={() => toggleSection('web')} />
      )}

      {/* Source: local files read or attached (web pages are in Web reading) */}
      {isSectionVisible('sources') && (
        <SourcesSection messages={taskMessages} cwd={activeTaskCwd} collapsed={Boolean(collapsed.source)} onToggle={() => toggleSection('source')} />
      )}

      {/* Quick Notes */}
      {isSectionVisible('quickNotes') && (
        <section data-testid="right-dock-quick-notes">
          <button
            type="button"
            onClick={() => setOpenModal('quickNotes')}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: 12,
              fontWeight: 500,
              color: 'var(--text-muted)',
            }}
          >
            <span>{t('dock.quickNotes')}</span>
            <ArrowUpRight size={14} style={{ color: 'var(--text-muted)' }} />
          </button>
        </section>
      )}
    </aside>
  );
};
