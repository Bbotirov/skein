import { useTranslation } from 'react-i18next';
import type { BackgroundProcessInfo } from '../../shared/tools';
import { isFullSidebarShown, RIGHT_DOCK_MIN_WIDTH, useAppStore } from '../store/appStore';
import { useSessionStore, type TaskItem } from '../store/sessionStore';
import { useSubagentStore, type SubagentEntry } from '../store/subagentStore';

export type BgTaskDotKind = 'run' | 'queue' | 'attention';

export function collectBackgroundTaskDots(params: {
  backgroundProcesses: BackgroundProcessInfo[];
  tasks: TaskItem[];
  activeTaskId: string | null;
  subagentEntries: Record<string, SubagentEntry>;
}): { count: number; dots: BgTaskDotKind[] } {
  const dots: BgTaskDotKind[] = [];
  for (const proc of params.backgroundProcesses) {
    if (proc.status === 'running') dots.push('run');
  }
  for (const sub of Object.values(params.subagentEntries)) {
    const st = sub.activity?.status;
    if (st === 'running' || (!st && (sub.phase === 'loading' || sub.phase === 'live'))) {
      dots.push('run');
    }
  }
  for (const task of params.tasks) {
    if (task.id === params.activeTaskId) continue;
    if (task.status === 'waiting') dots.push('attention');
    else if (task.status === 'running') dots.push('run');
    else if (task.queuedPrompts.length > 0) dots.push('queue');
  }
  return { count: dots.length, dots };
}

const NO_TASKS: TaskItem[] = [];

export function BackgroundTasksPill() {
  const { t } = useTranslation();
  const backgroundProcesses = useSessionStore((s) => s.backgroundProcesses);
  const tasks = useSessionStore((s) => s.tasks);
  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  const subagentEntries = useSubagentStore((s) => s.entries);
  const windowWidth = useAppStore((s) => s.windowWidth);
  const tasksShownElsewhere = useAppStore((s) => s.activeView === 'new-task' || isFullSidebarShown(s));
  const setRightDockOpen = useAppStore((s) => s.setRightDockOpen);
  const setRightDockDrawerOpen = useAppStore((s) => s.setRightDockDrawerOpen);

  const { count, dots } = collectBackgroundTaskDots({
    backgroundProcesses,
    tasks: tasksShownElsewhere ? NO_TASKS : tasks,
    activeTaskId,
    subagentEntries,
  });

  if (count === 0) return null;

  const compact = windowWidth < RIGHT_DOCK_MIN_WIDTH;
  const fullLabel = t('bgTasksPill.running', { count });

  const handleOpen = () => {
    setRightDockOpen(true);
    if (windowWidth < RIGHT_DOCK_MIN_WIDTH) {
      setRightDockDrawerOpen(true);
    }
  };

  return (
    <div className="bg-tasks-pill-wrap">
      <button
        type="button"
        className="bg-tasks-pill"
        data-testid="background-tasks-pill"
        data-count={count}
        data-compact={compact ? 'true' : 'false'}
        aria-label={fullLabel}
        title={t('bgTasksPill.tooltip')}
        onClick={handleOpen}
      >
        <span className="bg-tasks-dots" aria-hidden="true">
          {dots.slice(0, 5).map((kind, i) => (
            <span key={i} className="bg-tasks-dot" data-testid="bg-tasks-dot" data-dot={kind} />
          ))}
        </span>
        <span>{compact ? count : fullLabel}</span>
      </button>
    </div>
  );
}
