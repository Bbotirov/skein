import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { confirmAndDeleteTask } from './taskDelete';
import {
  Pencil,
  Pin,
  Mail,
  GitBranch,
  MoreHorizontal,
  ChevronRight,
  Copy,
  Files,
  Download,
  Archive,
  Trash2,
  History,
  Minimize2,
  Eraser,
} from 'lucide-react';
import type { TaskItem } from '../store/sessionStore';
import { useSessionStore } from '../store/sessionStore';
import { useAppStore } from '../store/appStore';
import { useTaskContextActions } from './useTaskContextActions';
import { Menu, MenuItem } from './ui/Menu';

export interface TaskContextMenuProps {
  task: TaskItem;
  position: { left: number; top: number };
  onClose: () => void;
  onStartRename: () => void;
}

export const TaskContextMenu: React.FC<TaskContextMenuProps> = ({
  task,
  position,
  onClose,
  onStartRename,
}) => {
  const { t } = useTranslation();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = useId();

  const togglePinTask = useSessionStore((s) => s.togglePinTask);
  const toggleUnreadTask = useSessionStore((s) => s.toggleUnreadTask);
  const forkTask = useSessionStore((s) => s.forkTask);
  const createTask = useSessionStore((s) => s.createTask);
  const renameTask = useSessionStore((s) => s.renameTask);
  const contextActions = useTaskContextActions(task.id);
  const exportTask = useSessionStore((s) => s.exportTask);
  const archiveTask = useSessionStore((s) => s.archiveTask);
  const pushToast = useAppStore((s) => s.pushToast);
  const navigate = useAppStore((s) => s.navigate);
  const setCheckpointsTaskId = useAppStore((s) => s.setCheckpointsTaskId);

  const handleExport = async () => {
    const res = await exportTask(task.id, 'markdown');
    if (res.saved) {
      pushToast(t('taskMenu.exportedNotice'), 'success');
    }
    onClose();
  };

  return (
    <Menu
      open
      onClose={onClose}
      label={t('s28.sidebar.taskMenu')}
      className="task-context-menu"
      style={{ left: Math.min(position.left, window.innerWidth - 230), top: position.top, minWidth: 196 }}
    >
      <MenuItem
        icon={<Pencil size={14} aria-hidden="true" />}
        data-testid="task-context-rename"
        onSelect={() => {
          onClose();
          onStartRename();
        }}
      >
        {t('taskMenu.rename')}
      </MenuItem>

      <MenuItem
        icon={<Pin size={14} aria-hidden="true" />}
        onSelect={() => {
          togglePinTask(task.id);
          onClose();
        }}
      >
        {task.pinned ? t('taskMenu.unpinGlobally') : t('taskMenu.pinGlobally')}
      </MenuItem>

      <MenuItem
        icon={<Mail size={14} aria-hidden="true" />}
        onSelect={() => {
          toggleUnreadTask(task.id);
          onClose();
        }}
      >
        {t('taskMenu.markAsUnread')}
      </MenuItem>

      <MenuItem
        icon={<GitBranch size={14} aria-hidden="true" />}
        data-testid="task-context-fork"
        onSelect={async () => {
          try {
            const forkedId = await forkTask(task.id);
            if (forkedId) {
              navigate('chat', { taskId: forkedId });
              pushToast(t('taskMenu.forkedNotice'), 'success');
            }
          } catch (err) {
            pushToast(err instanceof Error ? err.message : String(err), 'error');
          }
          onClose();
        }}
      >
        {t('taskMenu.forkSession')}
      </MenuItem>

      <MenuItem
        icon={<Files size={14} aria-hidden="true" />}
        data-testid="task-context-duplicate"
        onSelect={async () => {
          const dupTitle = `${task.title} (${t('taskMenu.copySuffix')})`;
          try {
            const dupId = await forkTask(task.id);
            if (dupId) {
              renameTask(dupId, dupTitle);
              navigate('chat', { taskId: dupId });
              pushToast(t('taskMenu.duplicatedNotice'), 'success');
              onClose();
              return;
            }
          } catch {
            // Fallback to creating a sibling blank task with the same workspace/cwd when session fork is unavailable
          }
          try {
            const created = await createTask(dupTitle, { cwd: task.cwd });
            navigate('chat', { taskId: created.id });
            pushToast(t('taskMenu.duplicatedNotice'), 'success');
          } catch (err) {
            pushToast(err instanceof Error ? err.message : String(err), 'error');
          }
          onClose();
        }}
      >
        {t('taskMenu.duplicate')}
      </MenuItem>

      <MenuItem
        icon={<History size={14} aria-hidden="true" />}
        data-testid="task-context-checkpoints"
        onSelect={() => {
          setCheckpointsTaskId(task.id);
          onClose();
        }}
      >
        {t('s28.menu.checkpoints')}
      </MenuItem>

      <div className="s28-submenu-wrap task-context-more-wrap" onMouseEnter={() => setMoreOpen(true)}>
        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          className="menu-item s28-menu-item s28-submenu-trigger"
          data-testid="task-context-more"
          data-open={moreOpen}
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          aria-controls={moreId}
          onClick={() => setMoreOpen(true)}
        >
          <span className="menu-item-icon s28-menu-icon" aria-hidden="true">
            <MoreHorizontal size={14} />
          </span>
          <span className="s28-menu-label">{t('taskMenu.more')}</span>
          <ChevronRight size={14} className="s28-menu-chevron" aria-hidden="true" />
        </button>

        {moreOpen && (
          <div id={moreId} role="menu" aria-label={t('taskMenu.more')} className="menu-popup s28-submenu task-context-submenu">
            <MenuItem
              icon={<Copy size={14} aria-hidden="true" />}
              onSelect={() => {
                void navigator.clipboard.writeText(task.id);
                pushToast(t('taskMenu.taskIdCopied'));
                onClose();
              }}
            >
              {t('taskMenu.copyTaskId')}
            </MenuItem>
            <MenuItem icon={<Download size={14} aria-hidden="true" />} onSelect={() => void handleExport()}>
              {t('taskMenu.exportHistory')}
            </MenuItem>
            <MenuItem
              icon={<Minimize2 size={14} aria-hidden="true" />}
              data-testid="task-context-compact"
              disabledReason={contextActions.busy ? t('taskActions.stopFirst') : undefined}
              onSelect={() => {
                if (contextActions.busy) return;
                void contextActions.compact();
                onClose();
              }}
            >
              {t('taskActions.compact')}
            </MenuItem>
            <MenuItem
              icon={<Eraser size={14} aria-hidden="true" />}
              data-testid="task-context-clear"
              disabledReason={contextActions.busy ? t('taskActions.stopFirst') : undefined}
              onSelect={() => {
                if (contextActions.busy) return;
                void contextActions.clear();
                onClose();
              }}
            >
              {t('taskActions.clear')}
            </MenuItem>
          </div>
        )}
      </div>

      <div className="menu-separator" role="separator" />

      <MenuItem
        icon={<Archive size={14} aria-hidden="true" />}
        className="danger"
        onSelect={() => {
          archiveTask(task.id);
          onClose();
        }}
      >
        {t('taskMenu.archive')}
      </MenuItem>

      <MenuItem
        icon={<Trash2 size={14} aria-hidden="true" />}
        className="danger"
        data-testid="task-context-delete"
        onSelect={() => {
          onClose();
          void confirmAndDeleteTask(task.id);
        }}
      >
        {t('taskMenu.permanentlyDelete')}
      </MenuItem>
    </Menu>
  );
};
