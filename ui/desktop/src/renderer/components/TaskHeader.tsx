import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  MoreHorizontal,
  GitBranch,
  PanelRight,
  Eye,
  Columns2,
  ListTodo,
  Share2,
  Bot,
  Users,
  GitFork,
  MessageSquareText,
} from 'lucide-react';
import { ShareDialog } from './modals/ShareDialog';
import type { TaskItem } from '../store/sessionStore';
import { useSessionStore } from '../store/sessionStore';
import { useAppStore } from '../store/appStore';
import { usePreviewStore } from '../store/previewStore';
import { TaskContextMenu } from './TaskContextMenu';
import { GoalChip } from './GoalEditor';
import { SessionBudgetChip } from './SessionBudgetChip';
import { FileAccessChip } from './FileAccessChip';
import { WorkspaceActions } from './WorkspaceActions';

export interface TaskHeaderProps {
  task: TaskItem;
}

export const TASK_HEADER_COMPACT_WIDTH = 1500;

function HeaderOverflowMenu({
  position,
  onClose,
  items,
}: {
  position: { left: number; top: number };
  onClose: () => void;
  items: Array<{ id: string; label: string; Icon: React.FC<{ size?: number }>; run: () => void }>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as Element)?.closest?.('[data-testid="task-header-overflow"]')) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const list = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
      e.preventDefault();
      const at = list.indexOf(document.activeElement as HTMLElement);
      list[(at + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="menu-popup" role="menu" data-testid="task-header-overflow-menu" style={{ left: Math.max(8, position.left), top: position.top, minWidth: 220 }}>
      {items.map(({ id, label, Icon, run }) => (
        <button
          key={id}
          type="button"
          role="menuitem"
          className="menu-item"
          data-testid={id}
          onClick={() => {
            onClose();
            run();
          }}
        >
          <span className="menu-item-left">
            <Icon size={14} />
            <span>{label}</span>
          </span>
        </button>
      ))}
    </div>
  );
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
  const windowWidth = useAppStore((s) => s.windowWidth);
  // S25-J: under 1500 px the secondary actions fold into a "⋯" menu.
  const compact = windowWidth < TASK_HEADER_COMPACT_WIDTH;
  const tight = windowWidth < 860;
  const ultraTight = windowWidth < 720;
  const worktreeDir = task.worktreeId ? (task.cwd.split(/[\\/]/).filter(Boolean).pop() ?? task.worktreeName ?? task.worktreeId) : '';
  const [overflowPos, setOverflowPos] = useState<{ left: number; top: number } | null>(null);
  const forkHere = async () => {
    try {
      const forkedId = await forkTask(task.id);
      if (forkedId) {
        navigate('chat', { taskId: forkedId });
        pushToast(t('taskMenu.forkedNotice'), 'success');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  return (
    <div
      className="task-header"
      style={{
        height: 44,
        padding: tight ? '0 10px' : '0 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 6,
        minWidth: 0,
        flexShrink: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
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

      <div style={{ display: 'flex', alignItems: 'center', gap: tight ? 4 : 6, flexShrink: 0 }}>
        {task.sideTask && (
          <span
            data-testid="task-side-chip"
            title={
              task.sideContext
                ? t('s22a.sideTasks.inheritedTitle', { summary: task.sideContext })
                : t('s22a.sideTasks.permissionLocked')
            }
            style={{
              height: 24,
              padding: tight ? '0 7px' : '0 8px',
              borderRadius: 9999,
              border: '1px solid var(--info-border, var(--border-subtle))',
              background: 'var(--info-dim)',
              color: 'var(--info)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 11.5,
              fontWeight: 500,
              flexShrink: 0,
            }}
          >
            <MessageSquareText size={12} />
            {!ultraTight && <span>{t('s22a.sideTasks.sideView')}</span>}
          </span>
        )}
        {task.worktreeId && (
          <span
            data-testid="task-worktree-chip"
            data-worktree-id={task.worktreeId}
            title={t('s22a.worktrees.headerChipTitle', {
              branch: task.worktreeBranch ?? task.worktreeName ?? task.worktreeId,
              path: task.cwd,
            })}
            style={{
              height: 24,
              maxWidth: ultraTight ? 34 : tight ? 150 : 260,
              padding: tight ? '0 7px' : '0 8px',
              borderRadius: 9999,
              border: '1px solid var(--accent-border, var(--border-subtle))',
              background: 'var(--accent-dim)',
              color: 'var(--accent)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 11.5,
              fontWeight: 500,
              minWidth: 0,
              overflow: 'hidden',
            }}
          >
            <GitFork size={12} style={{ flexShrink: 0 }} />
            {!ultraTight && (
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {t('s22a.worktrees.headerChip')}
                {!tight && worktreeDir ? ` · ${worktreeDir}` : ''}
              </span>
            )}
          </span>
        )}
        {!ultraTight && task.agentLabel && (
          <span className="home-agent-chip" data-testid="task-agent-chip" title={task.agentLabel}>
            {task.agentLabel.startsWith('Team:') ? <Users size={11} /> : <Bot size={11} />}
            {task.agentLabel}
          </span>
        )}
        {!ultraTight && <GoalChip taskId={task.id} />}
        {!ultraTight && <SessionBudgetChip task={task} />}
        {!task.sideTask && <FileAccessChip task={task} />}
        <button
          type="button"
          className="header-mode-chip"
          data-testid="header-plan-chip"
          data-kind="plan"
          data-active={planMode ? 'true' : 'false'}
          aria-pressed={planMode}
          aria-label={t('planCard.chip')}
          title={planMode ? t('planCard.chipOn') : t('planCard.chipOff')}
          onClick={togglePlanMode}
        >
          <ListTodo size={12} />
          {!ultraTight && t('planCard.chip')}
        </button>
        <span
          title={isRunning ? t('taskHeader.statusRunning') : t('taskHeader.statusOnline')}
          aria-label={isRunning ? t('taskHeader.statusRunning') : t('taskHeader.statusOnline')}
          style={{
            height: 24,
            padding: tight ? '0 7px' : '0 8px',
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
          {!tight && <span>{isRunning ? t('taskHeader.statusRunning') : t('taskHeader.statusOnline')}</span>}
        </span>

        <WorkspaceActions task={task} />

{!compact && (
          <>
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
          onClick={() => void forkHere()}
        >
          <GitBranch size={15} />
        </button>

        <button
          type="button"
          className="titlebar-icon-btn"
          data-testid="task-preview-btn"
          aria-label={t('s25.preview.openFile')}
          title={t('s25.preview.openFile')}
          onClick={() => void usePreviewStore.getState().pickAndPreview(task.id)}
        >
          <Eye size={15} />
        </button>

          </>
        )}
        <button
          type="button"
          className="titlebar-icon-btn"
          title={t('taskHeader.toggleDock')}
          style={{ color: rightDockOpen ? 'var(--text-primary)' : 'var(--text-muted)' }}
          onClick={toggleRightDock}
        >
          <PanelRight size={15} />
        </button>

        {!compact && (
          <button
            type="button"
            className="titlebar-icon-btn"
            title={t('taskHeader.toggleLayout')}
            onClick={toggleLayoutWideSplit}
          >
            <Columns2 size={15} />
          </button>
        )}
        {compact && (
          <button
            type="button"
            className="titlebar-icon-btn"
            data-testid="task-header-overflow"
            aria-label={t('s25.taskHeader.more')}
            title={t('s25.taskHeader.more')}
            aria-haspopup="menu"
            aria-expanded={Boolean(overflowPos)}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setOverflowPos(
                overflowPos
                  ? null
                  : { left: Math.max(8, Math.min(rect.right - 220, window.innerWidth - 228)), top: rect.bottom + 4 },
              );
            }}
          >
            <MoreHorizontal size={15} />
          </button>
        )}
      </div>

      {shareOpen && <ShareDialog task={task} onClose={() => setShareOpen(false)} />}

      {compact && overflowPos && (
        <HeaderOverflowMenu
          position={overflowPos}
          onClose={() => setOverflowPos(null)}
          items={[
            { id: 'task-share-btn', label: t('share.button'), Icon: Share2, run: () => setShareOpen(true) },
            { id: 'task-fork-btn', label: t('taskHeader.forkSession'), Icon: GitBranch, run: () => void forkHere() },
            { id: 'task-preview-btn', label: t('s25.preview.openFile'), Icon: Eye, run: () => void usePreviewStore.getState().pickAndPreview(task.id) },
            { id: 'task-layout-btn', label: t('taskHeader.toggleLayout'), Icon: Columns2, run: toggleLayoutWideSplit },
          ]}
        />
      )}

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
