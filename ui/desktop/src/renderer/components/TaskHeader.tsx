import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  MoreHorizontal,
  GitBranch,
  PanelRight,
  Columns2,
  ListTodo,
  Share2,
  Bot,
  Users,
} from 'lucide-react';
import { ShareDialog } from './modals/ShareDialog';
import type { TaskItem } from '../store/sessionStore';
import { useSessionStore } from '../store/sessionStore';
import { useAppStore } from '../store/appStore';
import { TaskContextMenu } from './TaskContextMenu';
import { GoalChip } from './GoalEditor';
import { FileAccessChip } from './FileAccessChip';
import { WorkspaceActions } from './WorkspaceActions';

export interface TaskHeaderProps {
  task: TaskItem;
}

export const TaskHeader: React.FC<TaskHeaderProps> = ({ task }) => {
  const { t } = useTranslation();
  const [menuPos, setMenuPos] = useState<{ left: number; top: number } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState(task.title);

  const renameTask = useSessionStore((s) => s.renameTask);
  const forkTask = useSessionStore((s) => s.forkTask);
  const toggleRightDock = useAppStore((s) => s.toggleRightDock);
  const toggleLayoutWideSplit = useAppStore((s) => s.toggleLayoutWideSplit);
  const rightDockOpen = useAppStore((s) => s.rightDockOpen);
  const pushToast = useAppStore((s) => s.pushToast);
  const navigate = useAppStore((s) => s.navigate);

  const planMode = useSessionStore((s) => s.planMode);
  const togglePlanMode = useSessionStore((s) => s.togglePlanMode);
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

        <button
          type="button"
          className="titlebar-icon-btn"
          aria-label="Task actions"
          data-testid="task-header-menu"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setMenuPos({ left: rect.left, top: rect.bottom + 4 });
          }}
        >
          <MoreHorizontal size={16} />
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {task.agentLabel && (
          <span className="home-agent-chip" data-testid="task-agent-chip" title={task.agentLabel}>
            {task.agentLabel.startsWith('Team:') ? <Users size={11} /> : <Bot size={11} />}
            {task.agentLabel}
          </span>
        )}
        <GoalChip taskId={task.id} />
        <FileAccessChip task={task} />
        <button
          type="button"
          className="header-mode-chip"
          data-testid="header-plan-chip"
          data-kind="plan"
          data-active={planMode ? 'true' : 'false'}
          aria-pressed={planMode}
          title={planMode ? t('planCard.chipOn') : t('planCard.chipOff')}
          onClick={togglePlanMode}
        >
          <ListTodo size={12} />
          {t('planCard.chip')}
        </button>
        <span
          title={isRunning ? t('taskHeader.statusRunning') : t('taskHeader.statusOnline')}
          aria-label={isRunning ? t('taskHeader.statusRunning') : t('taskHeader.statusOnline')}
          style={{
            height: 24,
            padding: '0 8px',
            borderRadius: 9999,
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-raised)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            color: 'var(--text-secondary)',
            fontSize: 11.5,
          }}
        >
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: 9999,
              background: isRunning ? 'var(--accent)' : 'var(--ok)',
            }}
          />
          <span>{isRunning ? t('taskHeader.statusRunning') : t('taskHeader.statusOnline')}</span>
        </span>

        <WorkspaceActions task={task} />

        <button
          type="button"
          className="titlebar-icon-btn"
          data-testid="task-share-btn"
          title={t('share.title')}
          aria-label={t('share.button')}
          onClick={() => setShareOpen(true)}
        >
          <Share2 size={15} />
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

      {shareOpen && <ShareDialog task={task} onClose={() => setShareOpen(false)} />}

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
