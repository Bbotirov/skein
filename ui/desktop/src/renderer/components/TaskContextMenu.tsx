import React, { useEffect, useRef, useState } from 'react';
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
  const [moreHover, setMoreHover] = useState(false);
  // A click pins the submenu so hover-out (or a re-render under the pointer) does not close it.
  const [morePinned, setMorePinned] = useState(false);
  const moreOpen = moreHover || morePinned;
  const ref = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const handleExport = async () => {
    const res = await exportTask(task.id, 'markdown');
    if (res.saved) {
      pushToast(t('taskMenu.exportedNotice'), 'success');
    }
    onClose();
  };

  return (
    <div
      ref={ref}
      className="menu-popup"
      style={{ left: Math.min(position.left, window.innerWidth - 230), top: position.top, minWidth: 196 }}
      role="menu"
    >
      <button
        type="button"
        className="menu-item"
        data-testid="task-context-rename"
        onClick={() => {
          onClose();
          onStartRename();
        }}
      >
        <span className="menu-item-left">
          <Pencil size={14} />
          <span>{t('taskMenu.rename')}</span>
        </span>
      </button>

      <button
        type="button"
        className="menu-item"
        onClick={() => {
          togglePinTask(task.id);
          onClose();
        }}
      >
        <span className="menu-item-left">
          <Pin size={14} />
          <span>{task.pinned ? t('taskMenu.unpinGlobally') : t('taskMenu.pinGlobally')}</span>
        </span>
      </button>

      <button
        type="button"
        className="menu-item"
        onClick={() => {
          toggleUnreadTask(task.id);
          onClose();
        }}
      >
        <span className="menu-item-left">
          <Mail size={14} />
          <span>{t('taskMenu.markAsUnread')}</span>
        </span>
      </button>

      <button
        type="button"
        className="menu-item"
        data-testid="task-context-fork"
        onClick={async () => {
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
        <span className="menu-item-left">
          <GitBranch size={14} />
          <span>{t('taskMenu.forkSession')}</span>
        </span>
      </button>

      <button
        type="button"
        className="menu-item"
        data-testid="task-context-duplicate"
        onClick={async () => {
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
        <span className="menu-item-left">
          <Files size={14} />
          <span>{t('taskMenu.duplicate')}</span>
        </span>
      </button>

      <button
        type="button"
        className="menu-item"
        data-testid="task-context-checkpoints"
        onClick={() => {
          setCheckpointsTaskId(task.id);
          onClose();
        }}
      >
        <span className="menu-item-left">
          <History size={14} />
          <span>Checkpoints</span>
        </span>
      </button>

      <div
        style={{ position: 'relative' }}
        onMouseEnter={() => setMoreHover(true)}
        onMouseLeave={() => setMoreHover(false)}
      >
        <button
          type="button"
          className="menu-item"
          data-testid="task-context-more"
          data-open={moreOpen}
          aria-expanded={moreOpen}
          onClick={() => setMorePinned((v) => !v)}
        >
          <span className="menu-item-left">
            <MoreHorizontal size={14} />
            <span>{t('taskMenu.more')}</span>
          </span>
          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
        </button>

        {moreOpen && (
          <div className="menu-popup" style={{ position: 'absolute', left: '100%', top: -4, marginLeft: 4, minWidth: 185 }}>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                void navigator.clipboard.writeText(task.id);
                pushToast(t('taskMenu.taskIdCopied'));
                onClose();
              }}
            >
              <span className="menu-item-left">
                <Copy size={14} />
                <span>{t('taskMenu.copyTaskId')}</span>
              </span>
            </button>
            <button type="button" className="menu-item" onClick={() => void handleExport()}>
              <span className="menu-item-left">
                <Download size={14} />
                <span>{t('taskMenu.exportHistory')}</span>
              </span>
            </button>
            <button
              type="button"
              className="menu-item"
              data-testid="task-context-compact"
              aria-disabled={contextActions.busy}
              title={contextActions.busy ? t('taskActions.stopFirst') : undefined}
              style={contextActions.busy ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
              onClick={() => {
                if (contextActions.busy) return;
                void contextActions.compact();
                onClose();
              }}
            >
              <span className="menu-item-left">
                <Minimize2 size={14} />
                <span>{t('taskActions.compact')}</span>
              </span>
            </button>
            <button
              type="button"
              className="menu-item"
              data-testid="task-context-clear"
              aria-disabled={contextActions.busy}
              title={contextActions.busy ? t('taskActions.stopFirst') : undefined}
              style={contextActions.busy ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
              onClick={() => {
                if (contextActions.busy) return;
                void contextActions.clear();
                onClose();
              }}
            >
              <span className="menu-item-left">
                <Eraser size={14} />
                <span>{t('taskActions.clear')}</span>
              </span>
            </button>
          </div>
        )}
      </div>

      <div className="menu-separator" />

      <button
        type="button"
        className="menu-item danger"
        onClick={() => {
          archiveTask(task.id);
          onClose();
        }}
      >
        <span className="menu-item-left">
          <Archive size={14} />
          <span>{t('taskMenu.archive')}</span>
        </span>
      </button>

      <button
        type="button"
        className="menu-item danger"
        data-testid="task-context-delete"
        onClick={() => {
          onClose();
          void confirmAndDeleteTask(task.id);
        }}
      >
        <span className="menu-item-left">
          <Trash2 size={14} />
          <span>{t('taskMenu.permanentlyDelete')}</span>
        </span>
      </button>
    </div>
  );
};
