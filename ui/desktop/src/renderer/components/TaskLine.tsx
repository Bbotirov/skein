import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { TaskItem, WorkspaceItem } from '../store/sessionStore';
import { recapSummaryLines } from '../../shared/recap';
import { useTaskRecap } from './dock/DockSections';
import type { SidebarTaskVisualState } from './sidebarTaskState';
import { formatTaskTime, liveStep, taskFolderName } from './taskGroups';

type TaskLineProps = {
  task: TaskItem;
  state: SidebarTaskVisualState;
  workspace: WorkspaceItem | null;
  now: Date;
  testId: string;
  request?: string;
  actionLabel?: string;
  onOpen: () => void;
};

/** One task as one line: thread mark, title, what is happening, folder, time. */
export function TaskLine({ task, state, workspace, now, testId, request, actionLabel, onOpen }: TaskLineProps) {
  const { t, i18n } = useTranslation();
  const recap = useTaskRecap(task.id);
  const outcome = recap ? recapSummaryLines(recap, 1)[0] : undefined;
  const detail = request ?? (state === 'running' ? liveStep(task) : null) ?? outcome;
  const stateLabel = state === 'idle' || state === 'unread' ? null : t(`s21_2.taskState.${state}`);
  const waits = state === 'question' || state === 'approval';

  return (
    <button type="button" className="continue-row" data-testid={testId} data-state={state} onClick={onOpen}>
      <span
        className="thread-mark"
        data-state={state}
        style={{ '--thread': workspace?.color } as CSSProperties}
        aria-hidden="true"
      />
      <span className="continue-title" title={task.title}>
        {task.title}
      </span>
      <span className="continue-outcome" title={detail}>
        {stateLabel && <span className="continue-state">{stateLabel}</span>}
        {detail}
      </span>
      <span className="continue-folder" title={task.cwd}>
        {taskFolderName(task.cwd, workspace?.name)}
      </span>
      {actionLabel && waits ? (
        <span className="continue-action">{actionLabel}</span>
      ) : (
        <time className="thread-time" dateTime={task.updatedAt}>
          {formatTaskTime(task.updatedAt, now, i18n.language)}
        </time>
      )}
    </button>
  );
}
