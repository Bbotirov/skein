import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Plus,
  CalendarClock,
  Search,
  Folder,
  MoreHorizontal,
  Pin,
  GitBranch,
  GitFork,
  CheckSquare,
  Archive,
  Trash2,
  HelpCircle,
  ShieldAlert,
  AlertCircle,
} from 'lucide-react';
import { hasWorkspaceDropTransfer } from '../../shared/dnd';
import { useAppStore } from '../store/appStore';
import { useSessionStore, type TaskItem } from '../store/sessionStore';
import { useAttentionBadge } from '../hooks/useAttentionBadge';
import { handleWorkspaceFolderDrop } from '../utils/dndFiles';
import { LeftRail } from './LeftRail';
import { TaskContextMenu } from './TaskContextMenu';
import { WorkspaceMenu } from './WorkspaceMenu';
import { confirmDialog } from './ui/ConfirmDialog';
import { LoadingState } from './ui/LoadingState';
import { Select } from './ui/Select';
import { filterTasksByWorkspace, readTaskFilter, TASK_FILTER_ALL, TASK_FILTER_NONE, writeTaskFilter } from './sidebarTaskFilter';
import { resolveSidebarTaskState } from './sidebarTaskState';

export const Sidebar: React.FC = () => {
  const { t } = useTranslation();
  const activeView = useAppStore((s) => s.activeView);
  const leftSidebarCollapsed = useAppStore((s) => s.leftSidebarCollapsed);
  const leftSidebarWidth = useAppStore((s) => s.leftSidebarWidth);
  const windowWidth = useAppStore((s) => s.windowWidth);
  const narrowSidebarDrawerOpen = useAppStore((s) => s.narrowSidebarDrawerOpen);
  const setNarrowSidebarDrawerOpen = useAppStore((s) => s.setNarrowSidebarDrawerOpen);
  const navigate = useAppStore((s) => s.navigate);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const setLeftSidebarWidth = useAppStore((s) => s.setLeftSidebarWidth);

  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const tasks = useSessionStore((s) => s.tasks);
  const hydrated = useSessionStore((s) => s.hydrated);
  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  const pendingApprovals = useSessionStore((s) => s.pendingApprovals);
  const bootSlow = useAppStore((s) => s.bootSlow);
  const { askUserTaskId } = useAttentionBadge();
  const setActiveWorkspaceId = useSessionStore((s) => s.setActiveWorkspaceId);
  const setActiveTaskId = useSessionStore((s) => s.setActiveTaskId);
  const renameTask = useSessionStore((s) => s.renameTask);
  const toggleUnreadTask = useSessionStore((s) => s.toggleUnreadTask);
  const archiveTask = useSessionStore((s) => s.archiveTask);
  const deleteTask = useSessionStore((s) => s.deleteTask);

  const [menuState, setMenuState] = useState<{ task: TaskItem; left: number; top: number } | null>(null);
  const [wsMenu, setWsMenu] = useState<{ id: string; left: number; top: number } | null>(null);
  const [wsRenamingId, setWsRenamingId] = useState<string | null>(null);
  const [wsRenameText, setWsRenameText] = useState('');
  const updateWorkspace = useSessionStore((s) => s.updateWorkspace);
  const removeWorkspace = useSessionStore((s) => s.removeWorkspace);
  const pushToast = useAppStore((s) => s.pushToast);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [wsDragOver, setWsDragOver] = useState(false);
  const [taskFilter, setTaskFilterState] = useState<string>(() => readTaskFilter());
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const setTaskFilter = (value: string) => {
    setTaskFilterState(value);
    writeTaskFilter(value);
  };
  const wsDropDepthRef = useRef(0);

  useEffect(() => {
    const resetDrag = () => {
      wsDropDepthRef.current = 0;
      setWsDragOver(false);
    };
    window.addEventListener('dragend', resetDrag);
    window.addEventListener('drop', resetDrag);
    return () => {
      window.removeEventListener('dragend', resetDrag);
      window.removeEventListener('drop', resetDrag);
    };
  }, []);

  const effectiveFilter = taskFilter === TASK_FILTER_ALL || taskFilter === TASK_FILTER_NONE || workspaces.some((w) => w.id === taskFilter) ? taskFilter : TASK_FILTER_ALL;
  const visibleTasks = useMemo(() => {
    // S22a-C: side tasks live in the tabs of their parent task, never as separate sidebar rows.
    const active = filterTasksByWorkspace(tasks.filter((x) => !x.archived && !x.isSideTask), effectiveFilter, workspaces);
    return [...active].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [tasks, effectiveFilter, workspaces]);

  const showFullSidebar =
    !leftSidebarCollapsed &&
    windowWidth >= 1100 &&
    (activeView === 'new-task' || activeView === 'chat' || activeView === 'automations');
  const showDrawerSidebar = !showFullSidebar && narrowSidebarDrawerOpen && windowWidth < 1100;

  useEffect(() => {
    if (!showDrawerSidebar) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"][aria-modal="true"]')) {
        setNarrowSidebarDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showDrawerSidebar, setNarrowSidebarDrawerOpen]);

  const commitWsRename = async (id: string) => {
    const name = wsRenameText.trim();
    setWsRenamingId(null);
    const ws = workspaces.find((w) => w.id === id);
    if (!ws || !name || name === ws.name) return;
    try {
      await updateWorkspace(id, { name });
    } catch (err) {
      pushToast(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err), 'error');
    }
  };

  const openTask = (taskId: string) => {
    setActiveTaskId(taskId);
    toggleUnreadTask(taskId, false);
    if (showDrawerSidebar) setNarrowSidebarDrawerOpen(false);
    navigate('chat', { taskId });
  };

  const handleDragStart = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = leftSidebarWidth;
    const onMove = (ev: MouseEvent) => {
      setLeftSidebarWidth(startW + (ev.clientX - startX));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  if (!showFullSidebar && !showDrawerSidebar) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', paddingLeft: 2 }}>
        <LeftRail />
      </div>
    );
  }

  const sidebarAside = (
    <aside
      data-testid={showDrawerSidebar ? 'sidebar-drawer' : undefined}
      role={showDrawerSidebar ? 'dialog' : undefined}
      aria-modal={showDrawerSidebar ? true : undefined}
      aria-label={showDrawerSidebar ? t('s21_2.snap.sidebarDrawer') : undefined}
      className={showDrawerSidebar ? 'sidebar-drawer' : undefined}
      style={{
        width: showDrawerSidebar ? Math.min(leftSidebarWidth + 16, Math.max(220, windowWidth - 64)) : leftSidebarWidth + 48,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: showDrawerSidebar ? '10px 8px 8px' : '2px 0 0 2px',
        position: 'relative',
        flexShrink: 0,
      }}
    >
      {/* Top sidebar navigation strip */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingLeft: showDrawerSidebar ? 4 : 48, paddingRight: 4 }}>
        <button
          type="button"
          className="sidebar-nav-row"
          onClick={() => {
            setActiveTaskId(null);
            if (showDrawerSidebar) setNarrowSidebarDrawerOpen(false);
            navigate('new-task');
          }}
        >
          <Plus size={16} />
          <span style={{ fontWeight: 500 }}>{t('nav.newTask')}</span>
        </button>

        <button
          type="button"
          className="sidebar-nav-row"
          data-active={activeView === 'automations'}
          onClick={() => {
            if (showDrawerSidebar) setNarrowSidebarDrawerOpen(false);
            navigate('automations');
          }}
        >
          <CalendarClock size={16} />
          <span>{t('nav.automations')}</span>
        </button>

        <button
          type="button"
          className="sidebar-nav-row"
          data-testid="sidebar-search"
          onClick={() => {
            if (showDrawerSidebar) setNarrowSidebarDrawerOpen(false);
            setOpenModal('globalSearch');
          }}
        >
          <Search size={16} />
          <span>{t('nav.search')}</span>
        </button>
      </div>

      {/* Lower section: Floating LeftRail + Workspaces & Recent Tasks */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: 10 }}>
        {!showDrawerSidebar && <LeftRail />}

        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            overflowY: 'auto',
            paddingRight: 4,
          }}
        >
          {/* Workspaces header + list (supports folder drop) */}
          <div
            data-testid="workspaces-drop-zone"
            data-drag-over={wsDragOver ? 'true' : 'false'}
            className="qv-drop-zone"
            onDragEnter={(e) => {
              if (!hasWorkspaceDropTransfer(e.dataTransfer?.types)) return;
              e.preventDefault();
              e.stopPropagation();
              wsDropDepthRef.current += 1;
              setWsDragOver(true);
            }}
            onDragOver={(e) => {
              if (!hasWorkspaceDropTransfer(e.dataTransfer?.types)) return;
              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
              if (!wsDragOver) setWsDragOver(true);
            }}
            onDragLeave={(e) => {
              if (!hasWorkspaceDropTransfer(e.dataTransfer?.types)) return;
              e.preventDefault();
              e.stopPropagation();
              wsDropDepthRef.current = Math.max(0, wsDropDepthRef.current - 1);
              if (wsDropDepthRef.current === 0) setWsDragOver(false);
            }}
            onDrop={(e) => {
              if (
                !hasWorkspaceDropTransfer(e.dataTransfer?.types) &&
                (!e.dataTransfer?.files || e.dataTransfer.files.length === 0)
              ) {
                return;
              }
              e.preventDefault();
              e.stopPropagation();
              wsDropDepthRef.current = 0;
              setWsDragOver(false);
              if (e.dataTransfer) {
                void handleWorkspaceFolderDrop(e.dataTransfer);
              }
            }}
            style={{
              borderRadius: 8,
              border: wsDragOver ? '1px dashed var(--accent)' : '1px solid transparent',
              padding: '2px 2px 4px',
              marginBottom: 4,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 4px 6px' }}>
              <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' }}>
                {t('nav.workspaces')}
              </span>
              <button
                type="button"
                data-testid="workspaces-add-btn"
                title={t('dialogs.newWorkspace')}
                aria-label={t('dialogs.newWorkspace')}
                onClick={() => setOpenModal('newWorkspace')}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 6,
                  background: 'var(--bg-raised)',
                  border: '1px solid var(--border-subtle)',
                  display: 'grid',
                  placeItems: 'center',
                  color: 'var(--text-secondary)',
                }}
              >
                <Plus size={13} />
              </button>
            </div>

            {wsDragOver && (
              <div
                data-testid="workspaces-drop-hint"
                style={{
                  margin: '0 4px 6px',
                  padding: '4px 8px',
                  borderRadius: 6,
                  background: 'var(--accent-dim)',
                  color: 'var(--accent)',
                  fontSize: 11.5,
                  fontWeight: 500,
                }}
              >
                {t('nav.dropWorkspaceHint')}
              </div>
            )}

            {workspaces.length === 0 ? (
              <div style={{ padding: '4px 4px 6px', fontSize: 11.5, color: 'var(--text-faint)' }}>
                {t('nav.noWorkspaces')}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginBottom: 4 }}>
                {workspaces.map((ws) => {
                  const selected = activeWorkspaceId === ws.id;
                  const renamingWs = wsRenamingId === ws.id;
                  return (
                    <div
                      key={ws.id}
                      className="task-row"
                      data-testid={`sidebar-workspace-${ws.id}`}
                      data-active={selected && activeView === 'new-task'}
                      role={renamingWs ? undefined : 'button'}
                      tabIndex={renamingWs ? -1 : 0}
                      aria-pressed={selected}
                      onClick={() => !renamingWs && setActiveWorkspaceId(selected ? null : ws.id)}
                      onKeyDown={(e) => {
                        if (renamingWs || e.target !== e.currentTarget) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setActiveWorkspaceId(selected ? null : ws.id);
                        } else if (e.key === 'F2') {
                          e.preventDefault();
                          setWsRenamingId(ws.id);
                          setWsRenameText(ws.name);
                        } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                          e.preventDefault();
                          const rect = e.currentTarget.getBoundingClientRect();
                          setWsMenu({ id: ws.id, left: rect.right + 4, top: rect.top });
                        }
                      }}
                    >
                      {renamingWs ? (
                        <input
                          autoFocus
                          className="qv-input"
                          data-testid="sidebar-workspace-rename"
                          aria-label={t('s25.workspaces.rename')}
                          style={{ height: 24, fontSize: 12.5, width: '100%' }}
                          value={wsRenameText}
                          maxLength={80}
                          onChange={(e) => setWsRenameText(e.target.value)}
                          onBlur={() => void commitWsRename(ws.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitWsRename(ws.id);
                            else if (e.key === 'Escape') {
                              e.stopPropagation();
                              setWsRenamingId(null);
                            }
                          }}
                          onClick={(e) => e.stopPropagation()}
                        />
                      ) : (
                        <>
                          <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                            <Folder size={14} style={{ color: ws.color || 'var(--accent)', flexShrink: 0 }} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={ws.path}>
                              {ws.name}
                            </span>
                          </span>
                          <button
                            type="button"
                            className="task-row-more"
                            data-testid={`sidebar-workspace-menu-${ws.id}`}
                            aria-label={t('s25.workspaces.menu')}
                            aria-haspopup="menu"
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              setWsMenu({ id: ws.id, left: rect.right + 4, top: rect.top });
                            }}
                          >
                            <MoreHorizontal size={14} />
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recent tasks */}
          <div style={{ padding: '4px 6px 6px', fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span>{t('nav.recentTasks')}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              {workspaces.length > 0 && (
                <Select
                  variant="compact"
                  data-testid="sidebar-task-filter"
                  aria-label={t('s25.sidebar.filterLabel')}
                  value={effectiveFilter}
                  onChange={(e) => setTaskFilter(e.target.value)}
                  style={{ maxWidth: 120 }}
                >
                  <option value={TASK_FILTER_ALL}>{t('s25.sidebar.allWorkspaces')}</option>
                  {workspaces.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                  <option value={TASK_FILTER_NONE}>{t('s25.sidebar.noWorkspace')}</option>
                </Select>
              )}
              {visibleTasks.length > 0 && (
                <button
                  type="button"
                  data-testid="sidebar-bulk-toggle"
                  title={t('s26.bulk.toggle')}
                  aria-label={t('s26.bulk.toggle')}
                  aria-pressed={bulkMode}
                  onClick={() => {
                    setBulkMode((prev) => {
                      if (prev) setSelectedTaskIds([]);
                      return !prev;
                    });
                  }}
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 6,
                    background: bulkMode ? 'var(--accent-dim)' : 'var(--bg-raised)',
                    border: bulkMode ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                    display: 'grid',
                    placeItems: 'center',
                    color: bulkMode ? 'var(--accent)' : 'var(--text-secondary)',
                    flexShrink: 0,
                  }}
                >
                  <CheckSquare size={12} />
                </button>
              )}
            </div>
          </div>

          {bulkMode && visibleTasks.length > 0 && (() => {
            const visibleIdSet = new Set(visibleTasks.map((x) => x.id));
            const effectiveSelected = selectedTaskIds.filter((id) => visibleIdSet.has(id));
            const count = effectiveSelected.length;
            return (
              <div
                data-testid="sidebar-bulk-bar"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 4,
                  margin: '0 4px 6px',
                  padding: '4px 6px',
                  borderRadius: 7,
                  background: 'var(--bg-raised)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 11,
                }}
              >
                <span data-testid="sidebar-bulk-count" style={{ color: 'var(--text-secondary)', fontWeight: 500, whiteSpace: 'nowrap' }}>
                  {t('s26.bulk.selectedCount', { count })}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                  <button
                    type="button"
                    data-testid="sidebar-bulk-select-all"
                    className="btn-outline"
                    style={{ height: 22, padding: '0 6px', fontSize: 10.5 }}
                    onClick={() => setSelectedTaskIds(visibleTasks.map((x) => x.id))}
                  >
                    {t('s26.bulk.selectAll')}
                  </button>
                  <button
                    type="button"
                    data-testid="sidebar-bulk-archive"
                    className="btn-outline"
                    disabled={count === 0}
                    title={t('s26.bulk.archive')}
                    aria-label={t('s26.bulk.archive')}
                    style={{ height: 22, padding: '0 6px', fontSize: 10.5, display: 'inline-flex', alignItems: 'center', gap: 3 }}
                    onClick={() => {
                      if (count === 0) return;
                      for (const id of effectiveSelected) archiveTask(id);
                      setSelectedTaskIds([]);
                      setBulkMode(false);
                      pushToast(t('s26.bulk.archivedToast', { count }), 'success');
                    }}
                  >
                    <Archive size={11} />
                  </button>
                  <button
                    type="button"
                    data-testid="sidebar-bulk-delete"
                    className="btn-outline"
                    disabled={count === 0}
                    title={t('s26.bulk.delete')}
                    aria-label={t('s26.bulk.delete')}
                    style={{
                      height: 22,
                      padding: '0 6px',
                      fontSize: 10.5,
                      color: count > 0 ? 'var(--danger)' : undefined,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                    onClick={async () => {
                      if (count === 0) return;
                      const ok = await confirmDialog({
                        title: t('s26.bulk.confirmDeleteTitle'),
                        body: t('s26.bulk.confirmDeleteBody', { count }),
                        confirmLabel: t('s24.confirm.deleteTaskAction'),
                        danger: true,
                        testId: 'confirm-bulk-delete-tasks',
                      });
                      if (!ok) return;
                      for (const id of effectiveSelected) deleteTask(id);
                      setSelectedTaskIds([]);
                      setBulkMode(false);
                      pushToast(t('s26.bulk.deletedToast', { count }), 'success');
                    }}
                  >
                    <Trash2 size={11} />
                  </button>
                  <button
                    type="button"
                    data-testid="sidebar-bulk-clear"
                    className="btn-outline"
                    style={{ height: 22, padding: '0 6px', fontSize: 10.5 }}
                    onClick={() => {
                      setSelectedTaskIds([]);
                      setBulkMode(false);
                    }}
                  >
                    {t('s26.bulk.clear')}
                  </button>
                </div>
              </div>
            );
          })()}

          {visibleTasks.length === 0 ? (
            !hydrated ? (
              <LoadingState
                testId="sidebar-tasks-loading"
                label={t('s21_2.loading.tasks')}
                hint={bootSlow ? t('s21_2.loading.slowBoot') : undefined}
                skeletonLines={4}
              />
            ) : (
              <div style={{ padding: '4px 6px', fontSize: 12, color: 'var(--text-faint)' }} data-testid="sidebar-tasks-empty">
                {effectiveFilter === TASK_FILTER_ALL ? t('nav.noTasks') : t('s25.sidebar.noTasksHere')}
              </div>
            )
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {bootSlow && (
                <LoadingState
                  compact
                  testId="sidebar-slow-banner"
                  label={t('s21_2.loading.slowBoot')}
                />
              )}
              {visibleTasks.map((task) => {
                const isActive = activeView === 'chat' && activeTaskId === task.id;
                const isRenaming = renamingId === task.id;
                const visualState = resolveSidebarTaskState(task, {
                  pendingApprovalIds: pendingApprovals,
                  askUserTaskId,
                });
                const stateLabel =
                  visualState === 'running'
                    ? t('s21_2.taskState.running')
                    : visualState === 'question'
                      ? t('s21_2.taskState.question')
                      : visualState === 'approval'
                        ? t('s21_2.taskState.approval')
                        : visualState === 'error'
                          ? t('s21_2.taskState.error')
                          : visualState === 'unread'
                            ? t('s21_2.taskState.unread')
                            : '';
                const rowAriaLabel = stateLabel ? `${task.title} — ${stateLabel}` : task.title;

                return (
                  <div
                    key={task.id}
                    data-testid={`sidebar-task-${task.id}`}
                    data-status={task.status}
                    data-state={visualState}
                    className="task-row"
                    data-active={isActive}
                    role="button"
                    tabIndex={isRenaming ? -1 : 0}
                    aria-label={isRenaming ? undefined : rowAriaLabel}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                      if (isRenaming) return;
                      if (bulkMode) {
                        setSelectedTaskIds((prev) =>
                          prev.includes(task.id) ? prev.filter((id) => id !== task.id) : [...prev, task.id],
                        );
                        return;
                      }
                      openTask(task.id);
                    }}
                    onKeyDown={(e) => {
                      if (isRenaming || e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openTask(task.id);
                      } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                        e.preventDefault();
                        const rect = e.currentTarget.getBoundingClientRect();
                        setMenuState({ task, left: rect.right + 4, top: rect.top });
                      }
                    }}
                  >
                    {isRenaming ? (
                      <input
                        autoFocus
                        className="qv-input"
                        style={{ height: 24, fontSize: 12.5, width: '100%' }}
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        onBlur={() => {
                          renameTask(task.id, renameText);
                          setRenamingId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            renameTask(task.id, renameText);
                            setRenamingId(null);
                          } else if (e.key === 'Escape') {
                            setRenamingId(null);
                          }
                        }}
                        onClick={(e) => e.stopPropagation()}
                      />
                    ) : (
                      <>
                        <span className="task-row-main">
                          {bulkMode && (
                            <input
                              type="checkbox"
                              data-testid={`sidebar-bulk-check-${task.id}`}
                              checked={selectedTaskIds.includes(task.id)}
                              aria-label={task.title}
                              onClick={(e) => e.stopPropagation()}
                              onChange={() => {
                                setSelectedTaskIds((prev) =>
                                  prev.includes(task.id) ? prev.filter((id) => id !== task.id) : [...prev, task.id],
                                );
                              }}
                              style={{ accentColor: 'var(--accent)', cursor: 'pointer', flexShrink: 0 }}
                            />
                          )}
                          {task.pinned && <Pin size={11} style={{ color: 'var(--accent)', flexShrink: 0 }} />}
                          {task.isBranch && (
                            <span
                              data-testid="sidebar-task-branch"
                              title={t('branch.sidebarHint', {
                                parent: tasks.find((x) => x.id === task.parentSessionId)?.title ?? t('branch.parentUnknown'),
                              })}
                              style={{ display: 'inline-flex', flexShrink: 0, color: 'var(--text-muted)' }}
                            >
                              <GitBranch size={11} />
                            </span>
                          )}
                          {task.worktreeId && (
                            <span
                              data-testid="sidebar-task-worktree"
                              title={t('s22a.worktrees.sidebarHint', {
                                branch: task.worktreeBranch ?? task.worktreeName ?? task.worktreeId,
                                path: task.cwd,
                              })}
                              style={{ display: 'inline-flex', flexShrink: 0, color: 'var(--accent)' }}
                            >
                              <GitFork size={11} />
                            </span>
                          )}
                          {task.worktreeId ? (
                            <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
                              <span className="task-row-title" title={rowAriaLabel}>
                                {task.title}
                              </span>
                              <span
                                data-testid="sidebar-task-worktree-path"
                                title={task.cwd}
                                style={{
                                  fontSize: 10.5,
                                  lineHeight: 1.3,
                                  color: 'var(--text-faint)',
                                  fontFamily: 'var(--font-mono)',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {t('s22a.worktrees.sidebarPath', {
                                  branch: task.worktreeBranch ?? task.worktreeName ?? task.worktreeId,
                                  path: task.cwd,
                                })}
                              </span>
                            </span>
                          ) : (
                            <span className="task-row-title" title={rowAriaLabel}>
                              {task.title}
                            </span>
                          )}
                        </span>
                        <span className="task-row-right">
                          {visualState !== 'idle' && (
                            <span
                              className="task-state-ind"
                              data-testid="sidebar-task-state"
                              data-state={visualState}
                              role="img"
                              title={stateLabel}
                              aria-label={stateLabel}
                            >
                              {visualState === 'running' && (
                                <span className="task-dots-3x3" data-testid="sidebar-task-dots-3x3" aria-hidden="true">
                                  {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((cell) => (
                                    <span key={cell} className="task-dot-cell" data-cell={cell} />
                                  ))}
                                </span>
                              )}
                              {visualState === 'question' && <HelpCircle size={13} aria-hidden="true" />}
                              {visualState === 'approval' && <ShieldAlert size={13} aria-hidden="true" />}
                              {visualState === 'error' && <AlertCircle size={13} aria-hidden="true" />}
                              {visualState === 'unread' && <span className="task-state-dot" aria-hidden="true" />}
                            </span>
                          )}
                          <button
                            type="button"
                            className="task-row-more"
                            aria-label="Task menu"
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              setMenuState({ task, left: rect.right + 4, top: rect.top });
                            }}
                          >
                            <MoreHorizontal size={14} />
                          </button>
                        </span>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Resize drag handle */}
      {!showDrawerSidebar && (
        <div
          onMouseDown={handleDragStart}
          title="Resize sidebar"
          style={{
            position: 'absolute',
            top: 0,
            right: -4,
            bottom: 0,
            width: 6,
            cursor: 'col-resize',
          }}
        />
      )}

      {wsMenu && (() => {
        const ws = workspaces.find((w) => w.id === wsMenu.id);
        if (!ws) return null;
        return (
          <WorkspaceMenu
            ws={ws}
            position={{ left: wsMenu.left, top: wsMenu.top }}
            onClose={() => setWsMenu(null)}
            onRename={() => {
              setWsRenamingId(ws.id);
              setWsRenameText(ws.name);
            }}
            onColor={(color) => void updateWorkspace(ws.id, { color })}
            onReveal={() => void window.qoder.app.showInFolder(ws.path)}
            onRemove={async () => {
              const ok = await confirmDialog({
                title: t('s25.workspaces.removeTitle', { name: ws.name }),
                body: t('s25.workspaces.removeBody', { path: ws.path }),
                confirmLabel: t('s25.workspaces.remove'),
                danger: true,
                testId: 'workspace-remove-dialog',
              });
              if (ok) await removeWorkspace(ws.id);
            }}
          />
        );
      })()}

      {menuState && (
        <TaskContextMenu
          task={menuState.task}
          position={{ left: menuState.left, top: menuState.top }}
          onClose={() => setMenuState(null)}
          onStartRename={() => {
            setRenamingId(menuState.task.id);
            setRenameText(menuState.task.title);
          }}
        />
      )}
    </aside>
  );

  if (showDrawerSidebar) {
    return (
      <>
        <div style={{ display: 'flex', alignItems: 'center', paddingLeft: 2 }}>
          <LeftRail />
        </div>
        <div
          className="sidebar-drawer-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setNarrowSidebarDrawerOpen(false);
          }}
        >
          {sidebarAside}
        </div>
      </>
    );
  }

  return sidebarAside;
};
