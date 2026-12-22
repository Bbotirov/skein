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
import { isFullSidebarShown, useAppStore } from '../store/appStore';
import { useSessionStore, type TaskItem } from '../store/sessionStore';
import { useAttentionBadge } from '../hooks/useAttentionBadge';
import { handleWorkspaceFolderDrop } from '../utils/dndFiles';
import { HelpButton } from './HelpButton';
import { LeftRail, ProfileMenuButton } from './LeftRail';
import { TaskContextMenu } from './TaskContextMenu';
import { WorkspaceMenu } from './WorkspaceMenu';
import { confirmDialog } from './ui/ConfirmDialog';
import { LoadingState } from './ui/LoadingState';
import { Select } from './ui/Select';
import { Sheet } from './ui/Sheet';
import { EmptyState } from './ui/EmptyState';
import {
  filterTasksByWorkspace,
  findTaskWorkspace,
  readTaskFilter,
  TASK_FILTER_ALL,
  TASK_FILTER_NONE,
  writeTaskFilter,
} from './sidebarTaskFilter';
import { resolveSidebarTaskState, type SidebarTaskVisualState } from './sidebarTaskState';
import { formatTaskTime, groupTasks, liveStep, taskFolderName, type TaskGroupId } from './taskGroups';

function moveRowFocus(e: React.KeyboardEvent<HTMLElement>): void {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
  const list = e.currentTarget.closest('.sidebar-tasks-list');
  const rows = Array.from(list?.querySelectorAll<HTMLElement>('.task-row--thread') ?? []);
  const at = rows.indexOf(e.currentTarget);
  const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
  e.preventDefault();
  if (next !== undefined) rows[next]?.focus();
}

export const Sidebar: React.FC = () => {
  const { t, i18n } = useTranslation();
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

  const [menuState, setMenuState] = useState<{ task: TaskItem; left: number; top: number } | null>(
    null
  );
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

  const effectiveFilter =
    taskFilter === TASK_FILTER_ALL ||
    taskFilter === TASK_FILTER_NONE ||
    workspaces.some((w) => w.id === taskFilter)
      ? taskFilter
      : TASK_FILTER_ALL;
  const visibleTasks = useMemo(() => {
    // S22a-C: side tasks live in the tabs of their parent task, never as separate sidebar rows.
    const active = filterTasksByWorkspace(
      tasks.filter((x) => !x.archived && !x.sideTask),
      effectiveFilter,
      workspaces
    );
    return [...active].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [tasks, effectiveFilter, workspaces]);

  const showFullSidebar = isFullSidebarShown({ leftSidebarCollapsed, windowWidth, activeView });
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
      pushToast(
        err instanceof Error
          ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
          : String(err),
        'error'
      );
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
      <div className="sidebar-rail-slot">
        <LeftRail />
      </div>
    );
  }

  const startNewTask = () => {
    setActiveTaskId(null);
    if (showDrawerSidebar) setNarrowSidebarDrawerOpen(false);
    navigate('new-task');
  };

  const now = new Date();
  const stateOf = (task: TaskItem): SidebarTaskVisualState =>
    resolveSidebarTaskState(task, { pendingApprovalIds: pendingApprovals, askUserTaskId });
  const taskGroups = groupTasks(visibleTasks, stateOf, now);

  const renderTaskRow = (task: TaskItem, groupId: TaskGroupId) => {
    const isActive = activeView === 'chat' && activeTaskId === task.id;
    const isRenaming = renamingId === task.id;
    const visualState = stateOf(task);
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
    const workspace = findTaskWorkspace(task, workspaces);
    const folderName = taskFolderName(task.cwd, workspace?.name);
    const step = visualState === 'running' ? liveStep(task) : null;
    const needsWord =
      visualState === 'question' || visualState === 'approval' || visualState === 'error';
    const metaId = `thread-meta-${task.id}`;
    const rowAriaLabel = stateLabel ? `${task.title} — ${stateLabel}` : task.title;

    const toggleBulkSelection = () =>
      setSelectedTaskIds((prev) =>
        prev.includes(task.id) ? prev.filter((id) => id !== task.id) : [...prev, task.id]
      );

    return (
      <div key={task.id} role="listitem" className="task-row-wrap">
        {isRenaming ? (
          <input
            autoFocus
            className="qv-input task-row-rename-input"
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
            {bulkMode && (
              <input
                type="checkbox"
                className="task-row-check"
                data-testid={`sidebar-bulk-check-${task.id}`}
                checked={selectedTaskIds.includes(task.id)}
                aria-label={task.title}
                onChange={toggleBulkSelection}
              />
            )}
            <button
              type="button"
              data-testid={`sidebar-task-${task.id}`}
              data-status={task.status}
              data-state={visualState}
              className="task-row task-row--thread"
              onContextMenu={(e) => {
                e.preventDefault();
                setMenuState({ task, left: e.clientX, top: e.clientY });
              }}
              data-active={isActive}
              role="button"
              tabIndex={0}
              aria-label={rowAriaLabel}
              aria-describedby={metaId}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                if (bulkMode) {
                  toggleBulkSelection();
                  return;
                }
                openTask(task.id);
              }}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (bulkMode) toggleBulkSelection();
                  else openTask(task.id);
                } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  setMenuState({ task, left: rect.right + 4, top: rect.top });
                } else {
                  moveRowFocus(e);
                }
              }}
            >
              <span
                className="thread-mark"
                data-state={visualState}
                style={{ '--thread': workspace?.color } as React.CSSProperties}
                aria-hidden="true"
              />
              <span className="task-row-main">
                <span className="thread-line">
                  {task.pinned && <Pin size={11} className="task-row-pin" aria-hidden="true" />}
                  {task.isBranch && (
                    <span
                      className="task-row-flag"
                      data-testid="sidebar-task-branch"
                      title={t('branch.sidebarHint', {
                        parent:
                          tasks.find((x) => x.id === task.parentSessionId)?.title ??
                          t('branch.parentUnknown'),
                      })}
                    >
                      <GitBranch size={11} aria-hidden="true" />
                    </span>
                  )}
                  {task.worktreeId && (
                    <span
                      className="task-row-flag task-row-flag--accent"
                      data-testid="sidebar-task-worktree"
                      title={t('s22a.worktrees.sidebarHint', {
                        branch: task.worktreeBranch ?? task.worktreeName ?? task.worktreeId,
                        path: task.cwd,
                      })}
                    >
                      <GitFork size={11} aria-hidden="true" />
                    </span>
                  )}
                  <span className="task-row-title" title={rowAriaLabel}>
                    {task.title}
                  </span>
                </span>
                <span className="thread-meta" id={metaId}>
                  {step || needsWord || !task.worktreeId ? (
                    <span className="thread-meta-text" data-live={step ? '' : undefined}>
                      {step ?? (needsWord ? stateLabel : folderName)}
                    </span>
                  ) : null}
                  {task.worktreeId && (
                    <span
                      className="task-row-worktree-path"
                      data-testid="sidebar-task-worktree-path"
                      title={task.cwd}
                    >
                      {t('s22a.worktrees.sidebarPath', {
                        branch: task.worktreeBranch ?? task.worktreeName ?? task.worktreeId,
                        path: task.cwd,
                      })}
                    </span>
                  )}
                  <time className="thread-time" dateTime={task.updatedAt}>
                    {formatTaskTime(task.updatedAt, now, i18n.language, groupId === 'yesterday')}
                  </time>
                </span>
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
                      <span
                        className="task-dots-3x3"
                        data-testid="sidebar-task-dots-3x3"
                        aria-hidden="true"
                      >
                        {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((cell) => (
                          <span key={cell} className="task-dot-cell" data-cell={cell} />
                        ))}
                      </span>
                    )}
                    {visualState === 'question' && <HelpCircle size={13} aria-hidden="true" />}
                    {visualState === 'approval' && <ShieldAlert size={13} aria-hidden="true" />}
                    {visualState === 'error' && <AlertCircle size={13} aria-hidden="true" />}
                    {visualState === 'unread' && (
                      <span className="task-state-dot" aria-hidden="true" />
                    )}
                  </span>
                )}
              </span>
            </button>
            <button
              type="button"
              className="task-row-more"
              aria-label={t('s28.sidebar.taskMenu')}
              title={t('s28.sidebar.taskMenu')}
              onClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                setMenuState({ task, left: rect.right + 4, top: rect.top });
              }}
            >
              <MoreHorizontal size={14} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    );
  };

  const sidebarAside = (
    <aside
      data-testid={showDrawerSidebar ? 'sidebar-drawer' : undefined}
      aria-label={t('s21_2.snap.sidebarDrawer')}
      className={showDrawerSidebar ? 'sidebar-drawer sidebar-drawer--sheet' : 'sidebar-pane'}
      data-drawer={showDrawerSidebar ? 'true' : undefined}
      style={showDrawerSidebar ? undefined : { width: leftSidebarWidth + 44 }}
    >
      {!showDrawerSidebar && <LeftRail labelled onNewTask={startNewTask} />}

      <div className="sidebar-nav-strip" data-drawer={showDrawerSidebar ? 'true' : undefined}>
        {showDrawerSidebar && (
          <>
            <button
              type="button"
              className="sidebar-nav-row"
              data-active={activeView === 'new-task'}
              aria-current={activeView === 'new-task' ? 'page' : undefined}
              onClick={startNewTask}
            >
              <Plus size={16} aria-hidden="true" />
              <span className="sidebar-nav-label">{t('nav.newTask')}</span>
            </button>

            <button
              type="button"
              className="sidebar-nav-row"
              data-active={activeView === 'automations'}
              aria-current={activeView === 'automations' ? 'page' : undefined}
              onClick={() => {
                setNarrowSidebarDrawerOpen(false);
                navigate('automations');
              }}
            >
              <CalendarClock size={16} aria-hidden="true" />
              <span>{t('nav.automations')}</span>
            </button>
          </>
        )}

        <button
          type="button"
          className="sidebar-nav-row"
          data-testid="sidebar-search"
          onClick={() => {
            if (showDrawerSidebar) setNarrowSidebarDrawerOpen(false);
            setOpenModal('globalSearch');
          }}
        >
          <Search size={16} aria-hidden="true" />
          <span>{t('nav.search')}</span>
        </button>
      </div>

      <div className="sidebar-body">
        <div className="sidebar-tasks-column">
          <div className="sidebar-section-head sidebar-tasks-head">
            <span className="s28-group-title">{t('nav.recentTasks')}</span>
            <div className="sidebar-tasks-tools">
              {workspaces.length > 0 && (
                <Select
                  variant="compact"
                  data-testid="sidebar-task-filter"
                  aria-label={t('s25.sidebar.filterLabel')}
                  value={effectiveFilter}
                  onChange={(e) => setTaskFilter(e.target.value)}
                  className="sidebar-task-filter-select"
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
                  className="sidebar-icon-action"
                  data-active={bulkMode ? 'true' : 'false'}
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
                >
                  <CheckSquare size={12} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {bulkMode &&
            visibleTasks.length > 0 &&
            (() => {
              const visibleIdSet = new Set(visibleTasks.map((x) => x.id));
              const effectiveSelected = selectedTaskIds.filter((id) => visibleIdSet.has(id));
              const count = effectiveSelected.length;
              return (
                <div data-testid="sidebar-bulk-bar" className="sidebar-bulk-bar">
                  <span data-testid="sidebar-bulk-count" className="sidebar-bulk-count">
                    {t('s26.bulk.selectedCount', { count })}
                  </span>
                  <div className="sidebar-bulk-actions">
                    <button
                      type="button"
                      data-testid="sidebar-bulk-select-all"
                      className="btn-outline sidebar-bulk-btn"
                      onClick={() => setSelectedTaskIds(visibleTasks.map((x) => x.id))}
                    >
                      {t('s26.bulk.selectAll')}
                    </button>
                    <button
                      type="button"
                      data-testid="sidebar-bulk-archive"
                      className="btn-outline sidebar-bulk-btn"
                      disabled={count === 0}
                      title={t('s26.bulk.archive')}
                      aria-label={t('s26.bulk.archive')}
                      onClick={() => {
                        if (count === 0) return;
                        for (const id of effectiveSelected) archiveTask(id);
                        setSelectedTaskIds([]);
                        setBulkMode(false);
                        pushToast(t('s26.bulk.archivedToast', { count }), 'success');
                      }}
                    >
                      <Archive size={11} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="sidebar-bulk-delete"
                      className="btn-outline sidebar-bulk-btn sidebar-bulk-btn--danger"
                      disabled={count === 0}
                      title={t('s26.bulk.delete')}
                      aria-label={t('s26.bulk.delete')}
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
                      <Trash2 size={11} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="sidebar-bulk-clear"
                      className="btn-outline sidebar-bulk-btn"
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
              <div className="sidebar-empty" data-testid="sidebar-tasks-empty">
                {effectiveFilter === TASK_FILTER_ALL ? (
                  <EmptyState
                    compact
                    title={t('s28.sidebar.emptyTitle')}
                    description={t('s28.sidebar.emptyHint')}
                    action={
                      <button
                        type="button"
                        className="qv-btn qv-btn-primary sidebar-empty-cta"
                        onClick={() => {
                          setActiveTaskId(null);
                          navigate('new-task');
                        }}
                      >
                        {t('s28.sidebar.emptyCta')}
                      </button>
                    }
                  />
                ) : (
                  <div className="sidebar-empty-text">{t('s25.sidebar.noTasksHere')}</div>
                )}
              </div>
            )
          ) : (
            <div className="sidebar-tasks-list">
              {bootSlow && (
                <LoadingState
                  compact
                  testId="sidebar-slow-banner"
                  label={t('s21_2.loading.slowBoot')}
                />
              )}
              {taskGroups.map((group) => (
                <div
                  key={group.id}
                  role="list"
                  className="thread-group"
                  data-group={group.id}
                  aria-label={t(`s31.groups.${group.id}`)}
                >
                  <div className="thread-group-head" role="presentation">
                    <span>{t(`s31.groups.${group.id}`)}</span>
                    <span className="thread-group-count">{group.tasks.length}</span>
                  </div>
                  {group.tasks.map((task) => renderTaskRow(task, group.id))}
                </div>
              ))}
            </div>
          )}

          <div
            data-testid="workspaces-drop-zone"
            data-drag-over={wsDragOver ? 'true' : 'false'}
            className="qv-drop-zone sidebar-workspaces"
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
          >
            <div className="sidebar-section-head">
              <span className="s28-group-title">{t('nav.workspaces')}</span>
              <button
                type="button"
                className="titlebar-icon-btn sidebar-add-btn"
                data-testid="workspaces-add-btn"
                title={t('dialogs.newWorkspace')}
                aria-label={t('dialogs.newWorkspace')}
                onClick={() => setOpenModal('newWorkspace')}
              >
                <Plus size={13} aria-hidden="true" />
              </button>
            </div>

            {wsDragOver && (
              <div data-testid="workspaces-drop-hint" className="sidebar-drop-hint">
                {t('nav.dropWorkspaceHint')}
              </div>
            )}

            {workspaces.length === 0 ? (
              <div className="sidebar-empty-text">{t('nav.noWorkspaces')}</div>
            ) : (
              <div className="sidebar-ws-list">
                {workspaces.map((ws) => {
                  const selected = activeWorkspaceId === ws.id;
                  const renamingWs = wsRenamingId === ws.id;
                  return (
                    <div
                      key={ws.id}
                      role="listitem"
                      className="task-row-wrap"
                      data-workspace-row={ws.id}
                    >
                      {renamingWs ? (
                        <input
                          autoFocus
                          className="qv-input task-row-rename-input"
                          data-testid="sidebar-workspace-rename"
                          aria-label={t('s25.workspaces.rename')}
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
                        <button
                          type="button"
                          className="task-row task-row--workspace"
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setWsMenu({ id: ws.id, left: e.clientX, top: e.clientY });
                          }}
                          data-testid={`sidebar-workspace-${ws.id}`}
                          data-active={selected && activeView === 'new-task'}
                          role="button"
                          tabIndex={0}
                          aria-pressed={selected}
                          onClick={() => setActiveWorkspaceId(selected ? null : ws.id)}
                          onKeyDown={(e) => {
                            if (e.target !== e.currentTarget) return;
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
                          <span className="task-row-main">
                            <Folder
                              size={14}
                              className="task-row-folder"
                              style={{ color: ws.color || 'var(--accent-text)' }}
                              aria-hidden="true"
                            />
                            <span className="task-row-title" title={ws.path}>
                              {ws.name}
                            </span>
                          </span>
                        </button>
                      )}
                      {!renamingWs && (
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
                          <MoreHorizontal size={14} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {!showDrawerSidebar && (
        <div className="sidebar-foot">
          <ProfileMenuButton labelled />
          <HelpButton />
        </div>
      )}

      {/* Resize drag handle */}
      {!showDrawerSidebar && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t('s28.sidebar.resize')}
          aria-valuemin={190}
          aria-valuemax={360}
          aria-valuenow={leftSidebarWidth}
          tabIndex={0}
          className="sidebar-resizer"
          title={t('s28.sidebar.resize')}
          onMouseDown={handleDragStart}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              setLeftSidebarWidth(leftSidebarWidth - 8);
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              setLeftSidebarWidth(leftSidebarWidth + 8);
            } else if (e.key === 'Home') {
              e.preventDefault();
              setLeftSidebarWidth(190);
            } else if (e.key === 'End') {
              e.preventDefault();
              setLeftSidebarWidth(360);
            }
          }}
        />
      )}

      {wsMenu &&
        (() => {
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
        <div className="sidebar-rail-slot">
          <LeftRail />
        </div>
        <Sheet
          open
          onClose={() => setNarrowSidebarDrawerOpen(false)}
          side="left"
          width={Math.min(leftSidebarWidth + 16, Math.max(220, windowWidth - 64))}
          label={t('s21_2.snap.sidebarDrawer')}
          className="sidebar-sheet"
        >
          {sidebarAside}
        </Sheet>
      </>
    );
  }

  return sidebarAside;
};
