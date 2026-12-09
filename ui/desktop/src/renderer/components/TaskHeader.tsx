import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  MoreHorizontal,
  ChevronDown,
  GitBranch,
  Zap,
  ListChecks,
  PanelRight,
  Columns2,
} from 'lucide-react';
import type { TaskItem } from '../store/sessionStore';
import { useSessionStore } from '../store/sessionStore';
import { useAppStore } from '../store/appStore';
import { TaskContextMenu } from './TaskContextMenu';

export interface TaskHeaderProps {
  task: TaskItem;
}

export const TaskHeader: React.FC<TaskHeaderProps> = ({ task }) => {
  const { t } = useTranslation();
  const [menuPos, setMenuPos] = useState<{ left: number; top: number } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState(task.title);

  const renameTask = useSessionStore((s) => s.renameTask);
  const forkTask = useSessionStore((s) => s.forkTask);
  const toggleRightDock = useAppStore((s) => s.toggleRightDock);
  const toggleLayoutWideSplit = useAppStore((s) => s.toggleLayoutWideSplit);
  const rightDockOpen = useAppStore((s) => s.rightDockOpen);
  const pushToast = useAppStore((s) => s.pushToast);
  const navigate = useAppStore((s) => s.navigate);

  const isRunning = task.status === 'running';

  return (
    <div
      style={{
        height: 44,
        padding: '0 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexShrink: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
        {renaming ? (
          <input
            autoFocus
            className="qv-input"
            style={{ height: 28, fontSize: 13.5, width: 260 }}
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            onBlur={() => {
              renameTask(task.id, draftTitle);
              setRenaming(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                renameTask(task.id, draftTitle);
                setRenaming(false);
              } else if (e.key === 'Escape') {
                setRenaming(false);
              }
            }}
          />
        ) : (
          <span
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: 'var(--text-primary)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {task.title}
          </span>
        )}

        {task.qbotName && (
          <span data-testid="task-qbot-badge" className="qv-badge-beta" style={{ flexShrink: 0 }}>
            QBot: {task.qbotName}
          </span>
        )}

        <button
          type="button"
          className="titlebar-icon-btn"
          aria-label="Task actions"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setMenuPos({ left: rect.left, top: rect.bottom + 4 });
          }}
        >
          <MoreHorizontal size={16} />
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <button
          type="button"
          onClick={() => pushToast(isRunning ? t('taskHeader.statusRunning') : t('taskHeader.statusOnline'))}
          style={{
            height: 26,
            padding: '0 8px',
            borderRadius: 9999,
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-raised)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            color: 'var(--text-secondary)',
            fontSize: 12,
          }}
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: 9999,
              background: isRunning ? 'var(--accent)' : 'var(--ok)',
            }}
          />
          <ChevronDown size={12} />
        </button>

        <button
          type="button"
          className="titlebar-icon-btn"
          data-testid="task-fork-btn"
          title={t('taskHeader.forkSession')}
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
          }}
        >
          <GitBranch size={15} />
        </button>

        <button
          type="button"
          className="titlebar-icon-btn"
          title={t('taskHeader.diagnostics')}
          onClick={() => pushToast(`${task.modelId} · ${task.effort} · Context ${task.contextPercent}%`)}
        >
          <Zap size={15} />
        </button>

        <button
          type="button"
          className="titlebar-icon-btn"
          title={t('taskHeader.toggleProcesses')}
          onClick={toggleRightDock}
        >
          <ListChecks size={15} />
        </button>

        <button
          type="button"
          className="titlebar-icon-btn"
          title={t('taskHeader.toggleDock')}
          style={{ color: rightDockOpen ? 'var(--text-primary)' : 'var(--text-muted)' }}
          onClick={toggleRightDock}
        >
          <PanelRight size={15} />
        </button>

        <button
          type="button"
          className="titlebar-icon-btn"
          title={t('taskHeader.toggleLayout')}
          onClick={toggleLayoutWideSplit}
        >
          <Columns2 size={15} />
        </button>
      </div>

      {menuPos && (
        <TaskContextMenu
          task={task}
          position={menuPos}
          onClose={() => setMenuPos(null)}
          onStartRename={() => {
            setDraftTitle(task.title);
            setRenaming(true);
          }}
        />
      )}
    </div>
  );
};
