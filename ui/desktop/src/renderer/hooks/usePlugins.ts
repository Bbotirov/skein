import { useCallback, useEffect, useState } from 'react';
import type { PluginInfo, PluginsSnapshot } from '../../shared/plugins';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';

/** Live plugins snapshot: reloads on `plugins:changed` and whenever `reloadKey` changes. */
export function usePluginsSnapshot(reloadKey: unknown = null): {
  snapshot: PluginsSnapshot | null;
  error: string | null;
  reload: () => Promise<void>;
} {
  const [snapshot, setSnapshot] = useState<PluginsSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!window.qoder?.plugins) return;
    try {
      setSnapshot(await window.qoder.plugins.snapshot());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, reloadKey]);

  useEffect(() => {
    if (!window.qoder?.plugins) return undefined;
    return window.qoder.plugins.onChanged(() => void reload());
  }, [reload]);

  return { snapshot, error, reload };
}

export function activePlugins(snapshot: PluginsSnapshot | null): PluginInfo[] {
  return snapshot?.plugins.filter((p) => p.enabled && p.valid) ?? [];
}

/**
 * Qoder's "Create plugin" flow: a new task (the current one stays) whose workspace is `<dataDir>/plugins`,
 * with the creation command put into the composer, not sent.
 */
export async function startCreatePluginTask(): Promise<string> {
  const ctx = await window.qoder.plugins.createContext();
  const sess = useSessionStore.getState();
  sess.setPermissionMode('fullAccess');
  const task = await sess.createTask('', {
    workspaceId: null,
    cwd: ctx.pluginsDir,
    skipSend: true,
    systemPrompt: ctx.systemPrompt,
  });
  useSessionStore.getState().setActiveTaskId(task.id);
  useAppStore.getState().navigate('chat', { taskId: task.id });
  useSessionStore.getState().setComposerPrefill(ctx.prompt);
  return task.id;
}

/** A plugin `prompt` entrypoint: a new task with the prompt in the composer. */
export async function startPluginPromptTask(prompt: string): Promise<void> {
  const sess = useSessionStore.getState();
  sess.setActiveTaskId(null);
  useAppStore.getState().navigate('new-task');
  sess.setComposerPrefill(prompt);
}
