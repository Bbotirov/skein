import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Plus,
  CalendarClock,
  Search,
  Laptop,
  Cloud,
  Folder,
  MoreHorizontal,
  Pin,
} from 'lucide-react';
import { hasWorkspaceDropTransfer } from '../../shared/dnd';
import { useAppStore } from '../store/appStore';
import { useQBotStore } from '../store/qbotStore';
import { useSessionStore, type TaskItem } from '../store/sessionStore';
import { handleWorkspaceFolderDrop } from '../utils/dndFiles';
import { QBOT_AVATAR_MAP } from '../views/QBotView';
import { LeftRail } from './LeftRail';
import { TaskContextMenu } from './TaskContextMenu';

export const Sidebar: React.FC = () => {
  const { t } = useTranslation();
  const activeView = useAppStore((s) => s.activeView);
  const leftSidebarCollapsed = useAppStore((s) => s.leftSidebarCollapsed);
  const leftSidebarWidth = useAppStore((s) => s.leftSidebarWidth);
  const windowWidth = useAppStore((s) => s.windowWidth);
  const navigate = useAppStore((s) => s.navigate);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const setLeftSidebarWidth = useAppStore((s) => s.setLeftSidebarWidth);
  const pushToast = useAppStore((s) => s.pushToast);

  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const tasks = useSessionStore((s) => s.tasks);
  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  const setActiveWorkspaceId = useSessionStore((s) => s.setActiveWorkspaceId);
  const setActiveTaskId = useSessionStore((s) => s.setActiveTaskId);
  const renameTask = useSessionStore((s) => s.renameTask);
  const toggleUnreadTask = useSessionStore((s) => s.toggleUnreadTask);

  const [menuState, setMenuState] = useState<{ task: TaskItem; left: number; top: number } | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [wsDragOver, setWsDragOver] = useState(false);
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

  const visibleTasks = useMemo(() => {
    const active = tasks.filter((x) => !x.archived);
    return [...active].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [tasks]);

  const showFullSidebar =
    !leftSidebarCollapsed &&
    windowWidth >= 1100 &&
    (activeView === 'new-task' || activeView === 'chat' || activeView === 'automations');

  const isQBotMinimalSidebar = !leftSidebarCollapsed && windowWidth >= 1100 && activeView === 'qbot';

  const qbots = useQBotStore((s) => s.qbots);
  const selectedQBotId = useQBotStore((s) => s.selectedQBotId);
  const setSelectedQBotId = useQBotStore((s) => s.setSelectedQBotId);
  const openQBotCreateModal = useQBotStore((s) => s.openCreateModal);
  const loadQBots = useQBotStore((s) => s.loadQBots);

  useEffect(() => {
    if (isQBotMinimalSidebar) {
      void loadQBots();
    }
  }, [isQBotMinimalSidebar, loadQBots]);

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

  if (!showFullSidebar && !isQBotMinimalSidebar) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', paddingLeft: 2 }}>
        <LeftRail />
      </div>
    );
  }

  if (isQBotMinimalSidebar) {
    return (
      <aside style={{ width: 230, display: 'flex', flexDirection: 'column', gap: 14, padding: '4px 4px 0 2px', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingLeft: 48 }}>
          <button
            type="button"
            className="qv-input"
            style={{ flex: 1, height: 30, display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)', padding: '0 10px' }}
            onClick={() => setOpenModal('globalSearch')}
          >
            <Search size={13} />
            <span style={{ fontSize: 12.5 }}>{t('nav.search')}</span>
          </button>
          <button
            type="button"
            data-testid="qbot-sidebar-add-btn"
            className="qv-btn"
            style={{ width: 30, height: 30, padding: 0 }}
            title={t('views.createFirstQbot')}
            aria-label="Create QBot"
            onClick={() => openQBotCreateModal()}
          >
            <Plus size={14} />
          </button>
        </div>

        <div style={{ flex: 1, display: 'flex', gap: 10, minHeight: 0 }}>
          <div style={{ alignSelf: 'center' }}>
            <LeftRail />
          </div>
          {qbots.length === 0 ? (
            <div style={{ flex: 1, display: 'grid', placeItems: 'center', color: 'var(--text-faint)', fontSize: 12.5 }}>
              {t('views.qbotNoBots')}
            </div>
          ) : (
            <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
              {qbots.map((bot) => (
                <button
                  key={bot.id}
                  type="button"
                  className="task-row"
                  data-active={selectedQBotId === bot.id}
                  onClick={() => setSelectedQBotId(bot.id)}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <img
                      src={QBOT_AVATAR_MAP[bot.avatar]}
                      alt={bot.name}
                      style={{ width: 18, height: 18, borderRadius: 9999, flexShrink: 0 }}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {bot.name}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>
    );
  }

  return (
    <aside
      style={{
        width: leftSidebarWidth + 48,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: '2px 0 0 2px',
        position: 'relative',
        flexShrink: 0,
      }}
    >
      {/* Top sidebar navigation strip */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingLeft: 48, paddingRight: 4 }}>
        <button
          type="button"
          className="sidebar-nav-row"
          onClick={() => {
            setActiveTaskId(null);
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
          onClick={() => navigate('automations')}
        >
          <CalendarClock size={16} />
          <span>{t('nav.automations')}</span>
        </button>

        <button
          type="button"
          className="sidebar-nav-row"
          onClick={() => setOpenModal('globalSearch')}
        >
          <Search size={16} />
          <span>{t('nav.search')}</span>
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 8px 2px' }}>
          <button
            type="button"
            title={t('nav.local')}
            style={{
              width: 28,
              height: 28,
              borderRadius: 7,
              background: 'var(--bg-active)',
              border: '1px solid var(--border-strong)',
              display: 'grid',
              placeItems: 'center',
              color: 'var(--text-primary)',
            }}
          >
            <Laptop size={14} />
          </button>
          <button
            type="button"
            title={t('nav.cloud')}
            onClick={() => pushToast(t('nav.cloud'))}
            style={{
              width: 28,
              height: 28,
              borderRadius: 7,
              display: 'grid',
              placeItems: 'center',
              color: 'var(--text-muted)',
              opacity: 0.45,
            }}
          >
            <Cloud size={14} />
          </button>
        </div>
      </div>

      {/* Lower section: Floating LeftRail + Workspaces & Recent Tasks */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: 10 }}>
        <LeftRail />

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
                  return (
                    <button
                      key={ws.id}
                      type="button"
                      className="task-row"
                      data-active={selected && activeView === 'new-task'}
                      onClick={() => setActiveWorkspaceId(selected ? null : ws.id)}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <Folder size={14} style={{ color: ws.color || 'var(--accent)', flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {ws.name}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recent tasks */}
          <div style={{ padding: '4px 6px 6px', fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' }}>
            {t('nav.recentTasks')}
          </div>

          {visibleTasks.length === 0 ? (
            <div style={{ padding: '4px 6px', fontSize: 12, color: 'var(--text-faint)' }}>
              {t('nav.noTasks')}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {visibleTasks.map((task) => {
                const isActive = activeView === 'chat' && activeTaskId === task.id;
                const isRenaming = renamingId === task.id;

                return (
                  <div
                    key={task.id}
                    data-testid={`sidebar-task-${task.id}`}
                    className="task-row"
                    data-active={isActive}
                    onClick={() => {
                      if (isRenaming) return;
                      setActiveTaskId(task.id);
                      toggleUnreadTask(task.id, false);
                      navigate('chat', { taskId: task.id });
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
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                          {task.pinned && <Pin size={11} style={{ color: 'var(--accent)', flexShrink: 0 }} />}
                          {task.unread && (
                            <span
                              style={{
                                width: 6,
                                height: 6,
                                borderRadius: 9999,
                                background: 'var(--accent)',
                                flexShrink: 0,
                              }}
                            />
                          )}
                          {task.status === 'running' && (
                            <span
                              title="Running"
                              style={{
                                width: 6,
                                height: 6,
                                borderRadius: 9999,
                                background: 'var(--ok)',
                                flexShrink: 0,
                              }}
                            />
                          )}
                          {task.status === 'waiting' && (
                            <span
                              title="Waiting for approval"
                              style={{
                                width: 7,
                                height: 7,
                                borderRadius: 9999,
                                background: 'var(--accent)',
                                boxShadow: '0 0 0 2px rgba(250, 204, 21, 0.25)',
                                flexShrink: 0,
                              }}
                            />
                          )}
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {task.title}
                          </span>
                        </span>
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
};
