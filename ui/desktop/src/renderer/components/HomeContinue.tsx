import { useTranslation } from 'react-i18next';
import { useAppStore } from '../store/appStore';
import { useSessionStore, type TaskItem } from '../store/sessionStore';
import { useAttentionBadge } from '../hooks/useAttentionBadge';
import { pickContinueTasks } from './continueTasks';
import { findTaskWorkspace } from './sidebarTaskFilter';
import { resolveSidebarTaskState } from './sidebarTaskState';
import { TaskLine } from './TaskLine';

const MAX_ROWS = 5;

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
          <li key={task.id}>
            <TaskLine
              task={task}
              state={stateOf(task)}
              workspace={findTaskWorkspace(task, workspaces)}
              now={now}
              testId={`home-continue-${task.id}`}
              onOpen={() => open(task.id)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
