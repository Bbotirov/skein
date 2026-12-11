import { FILES_PANEL_NO_TASK, useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';

/** The task the workspace tools follow: the open chat's task, or none on other screens. */
function useToolsTask() {
  const activeView = useAppStore((s) => s.activeView);
  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  return useSessionStore((s) =>
    activeView === 'chat' && activeTaskId ? (s.tasks.find((t) => t.id === activeTaskId) ?? null) : null,
  );
}

/** Per-task key under which the files panel open state is remembered. */
export function useFilesPanelKey(): string {
  return useToolsTask()?.id ?? FILES_PANEL_NO_TASK;
}

/** Folder for the files tree and new terminals: the task cwd, else the selected workspace ('' → Skein default). */
export function useWorkspaceCwd(): string {
  const task = useToolsTask();
  const wsPath = useSessionStore((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId)?.path ?? '');
  return task ? task.cwd : wsPath;
}
