import React from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../store/appStore';
import { useSessionStore, type TaskItem, type WorkspaceItem } from '../store/sessionStore';
import { useAttentionBadge } from '../hooks/useAttentionBadge';
import { recapSummaryLines } from '../../shared/recap';
import { useTaskRecap } from './dock/DockSections';
import { pickContinueTasks } from './continueTasks';
import { findTaskWorkspace } from './sidebarTaskFilter';
import { resolveSidebarTaskState, type SidebarTaskVisualState } from './sidebarTaskState';
import { formatTaskTime, liveStep, taskFolderName } from './taskGroups';

const MAX_ROWS = 5;

type RowProps = {
  task: TaskItem;
  state: SidebarTaskVisualState;
  workspace: WorkspaceItem | null;
  now: Date;
  onOpen: () => void;
};

function ContinueRow({ task, state, workspace, now, onOpen }: RowProps) {
  const { t, i18n } = useTranslation();
  const recap = useTaskRecap(task.id);
  const step = state === 'running' ? liveStep(task) : null;
  const stateLabel = state === 'idle' || state === 'unread' ? null : t(`s21_2.taskState.${state}`);
  const outcome = recap ? recapSummaryLines(recap, 1)[0] : undefined;
  const folder = taskFolderName(task.cwd, workspace?.name);

  return (
    <li>
      <button
        type="button"
        className="continue-row"
        data-testid={`home-continue-${task.id}`}
        data-state={state}
        onClick={onOpen}
      >
        <span
          className="thread-mark"
          data-state={state}
          style={{ '--thread': workspace?.color } as React.CSSProperties}
          aria-hidden="true"
        />
        <span className="continue-title" title={task.title}>
          {task.title}
        </span>
        <span className="continue-outcome" title={step ?? outcome}>
          {stateLabel && <span className="continue-state">{stateLabel}</span>}
          {step ?? outcome}
        </span>
        <span className="continue-folder" title={task.cwd}>
          {folder}
        </span>
        <time className="thread-time" dateTime={task.updatedAt}>
          {formatTaskTime(task.updatedAt, now, i18n.language)}
        </time>
      </button>
    </li>
  );
}

export function HomeContinue() {
  const { t } = useTranslation();
  const navigate = useAppStore((s) => s.navigate);
  const tasks = useSessionStore((s) => s.tasks);
  const workspaces = useSessionStore((s) => s.workspaces);
  const pendingApprovals = useSessionStore((s) => s.pendingApprovals);
  const setActiveTaskId = useSessionStore((s) => s.setActiveTaskId);
  const toggleUnreadTask = useSessionStore((s) => s.toggleUnreadTask);
  const { askUserTaskId } = useAttentionBadge();

  const stateOf = (task: TaskItem) =>
    resolveSidebarTaskState(task, { pendingApprovalIds: pendingApprovals, askUserTaskId });
  const rows = pickContinueTasks(tasks, stateOf, MAX_ROWS);
  if (rows.length === 0) return null;

  const now = new Date();
  const open = (taskId: string) => {
    setActiveTaskId(taskId);
    toggleUnreadTask(taskId, false);
    navigate('chat', { taskId });
  };

  return (
    <section className="home-continue" aria-labelledby="home-continue-title">
      <h2 id="home-continue-title" className="home-section-title">
        {t('s31.home.continue')}
      </h2>
      <ul className="continue-list">
        {rows.map((task) => (
          <ContinueRow
            key={task.id}
            task={task}
            state={stateOf(task)}
            workspace={findTaskWorkspace(task, workspaces)}
            now={now}
            onOpen={() => open(task.id)}
          />
        ))}
      </ul>
    </section>
  );
}
