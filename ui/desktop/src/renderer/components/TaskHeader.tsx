import React, { useRef, useState } from 'react';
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
import { Menu, MenuItem } from './ui/Menu';
import { findTaskWorkspace } from './sidebarTaskFilter';
import { taskFolderName } from './taskGroups';
import { resolveSidebarTaskState } from './sidebarTaskState';
import { useAttentionBadge } from '../hooks/useAttentionBadge';

export interface TaskHeaderProps {
  task: TaskItem;
}

export const TASK_HEADER_COMPACT_WIDTH = 1500;

function HeaderOverflowMenu({
  position,
  onClose,
  items,
  returnFocusRef,
}: {
  position: { left: number; top: number };
  onClose: () => void;
  items: Array<{ id: string; label: string; Icon: React.FC<{ size?: number; 'aria-hidden'?: boolean | 'true' | 'false' }>; run: () => void }>;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}) {
  return (
    <Menu
      open
      onClose={onClose}
      label={items[0]?.label ?? ''}
      className="task-overflow-menu"
      data-testid="task-header-overflow-menu"
      anchorSelector='[data-testid="task-header-overflow"]'
      returnFocusRef={returnFocusRef}
      style={{ left: Math.max(8, position.left), top: position.top }}
    >
      {items.map(({ id, label, Icon, run }) => (
        <MenuItem
          key={id}
          icon={<Icon size={14} aria-hidden="true" />}
          data-testid={id}
          onSelect={() => {
            onClose();
            run();
          }}
        >
          {label}
        </MenuItem>
      ))}
    </Menu>
  );
}

export const TaskHeader: React.FC<TaskHeaderProps> = ({ task }) => {
  const { t } = useTranslation();
  const [menuPos, setMenuPos] = useState<{ left: number; top: number } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState(task.title);
  const overflowBtnRef = useRef<HTMLButtonElement>(null);

  const renameTask = useSessionStore((s) => s.renameTask);
  const forkTask = useSessionStore((s) => s.forkTask);
  const toggleRightDock = useAppStore((s) => s.toggleRightDock);
  const toggleLayoutWideSplit = useAppStore((s) => s.toggleLayoutWideSplit);
  const rightDockOpen = useAppStore((s) => s.rightDockOpen);
  const pushToast = useAppStore((s) => s.pushToast);
  const navigate = useAppStore((s) => s.navigate);

  const planMode = useSessionStore((s) => s.planMode);
  const togglePlanMode = useSessionStore((s) => s.togglePlanMode);
  const pendingApprovalIds = useSessionStore((s) => s.pendingApprovals);
  const { askUserTaskId } = useAttentionBadge();
  const state = resolveSidebarTaskState(task, { pendingApprovalIds, askUserTaskId });
  const isQuiet = state === 'idle' || state === 'unread';
  const stateLabel = isQuiet ? t('taskHeader.statusOnline') : t(`s21_2.taskState.${state}`);
  const workspaces = useSessionStore((s) => s.workspaces);
  const workspace = findTaskWorkspace(task, workspaces);
  const folder = taskFolderName(task.cwd, workspace?.name);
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

  const startRename = () => {
    setDraftTitle(task.title);
    setRenaming(true);
  };

  return (
    <div className="task-header" data-tight={tight || undefined} data-ultra-tight={ultraTight || undefined}>
      <div className="task-header-left">
        <span
          className="thread-mark"
          data-state={state}
          style={{ '--thread': workspace?.color } as React.CSSProperties}
          aria-hidden="true"
        />
        {folder && !tight && (
          <span className="task-header-folder" title={task.cwd}>
            {folder}
          </span>
        )}
        {renaming ? (
          <input
            autoFocus
            className="qv-input task-header-rename"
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
          <span className="task-header-title" title={task.title} onDoubleClick={startRename}>
            {task.title}
          </span>
        )}

        <button
          type="button"
          className="titlebar-icon-btn"
          aria-label={t('s28.a11y.taskActions')}
          title={t('s28.a11y.taskActions')}
          data-testid="task-header-menu"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setMenuPos({ left: rect.left, top: rect.bottom + 4 });
          }}
        >
          <MoreHorizontal size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="task-header-right">
        <div className="task-header-context">
          {task.sideTask && (
            <span
              className="task-chip task-chip--info"
              data-testid="task-side-chip"
              title={
                task.sideContext
                  ? t('s22a.sideTasks.inheritedTitle', { summary: task.sideContext })
                  : t('s22a.sideTasks.permissionLocked')
              }
            >
              <MessageSquareText size={12} aria-hidden="true" />
              {!ultraTight && <span>{t('s22a.sideTasks.sideView')}</span>}
            </span>
          )}
          {task.worktreeId && (
            <span
              className="task-chip task-chip--accent"
              data-testid="task-worktree-chip"
              data-worktree-id={task.worktreeId}
              title={t('s22a.worktrees.headerChipTitle', {
                branch: task.worktreeBranch ?? task.worktreeName ?? task.worktreeId,
                path: task.cwd,
              })}
            >
              <GitFork size={12} aria-hidden="true" />
              {!ultraTight && (
                <span className="task-chip-label">
                  {t('s22a.worktrees.headerChip')}
                  {!tight && worktreeDir ? ` · ${worktreeDir}` : ''}
                </span>
              )}
            </span>
          )}
          {!ultraTight && task.agentLabel && (
            <span className="home-agent-chip" data-testid="task-agent-chip" title={task.agentLabel}>
              {task.agentLabel.startsWith('Team:') ? <Users size={11} aria-hidden="true" /> : <Bot size={11} aria-hidden="true" />}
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
            <ListTodo size={12} aria-hidden="true" />
            <span className="chip-label">{t('planCard.chip')}</span>
          </button>
          <span
            className="task-status-chip"
            role="status"
            aria-live="polite"
            data-state={state}
          >
            {stateLabel}
          </span>
        </div>

        <span className="task-header-sep" aria-hidden="true" />

        <div className="task-header-actions">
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
                <Share2 size={15} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="titlebar-icon-btn"
                data-testid="task-fork-btn"
                title={t('taskHeader.forkSession')}
                aria-label={t('taskHeader.forkSession')}
                onClick={() => void forkHere()}
              >
                <GitBranch size={15} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="titlebar-icon-btn"
                data-testid="task-preview-btn"
                aria-label={t('s25.preview.openFile')}
                title={t('s25.preview.openFile')}
                onClick={() => void usePreviewStore.getState().pickAndPreview(task.id)}
              >
                <Eye size={15} aria-hidden="true" />
              </button>
            </>
          )}
          <button
            type="button"
            className="titlebar-icon-btn"
            aria-label={t('taskHeader.toggleDock')}
            title={t('taskHeader.toggleDock')}
            data-active={rightDockOpen ? 'true' : undefined}
            onClick={toggleRightDock}
          >
            <PanelRight size={15} aria-hidden="true" />
          </button>

          {!compact && (
            <button
              type="button"
              className="titlebar-icon-btn"
              aria-label={t('taskHeader.toggleLayout')}
              title={t('taskHeader.toggleLayout')}
              onClick={toggleLayoutWideSplit}
            >
              <Columns2 size={15} aria-hidden="true" />
            </button>
          )}
          {compact && (
            <button
              ref={overflowBtnRef}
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
              <MoreHorizontal size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {shareOpen && <ShareDialog task={task} onClose={() => setShareOpen(false)} />}

      {compact && overflowPos && (
        <HeaderOverflowMenu
          position={overflowPos}
          onClose={() => setOverflowPos(null)}
          returnFocusRef={overflowBtnRef}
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
          onStartRename={startRename}
        />
      )}
    </div>
  );
};
