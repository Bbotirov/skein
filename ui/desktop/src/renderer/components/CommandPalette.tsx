import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalShell } from './ui/Modal';
import { Command } from 'lucide-react';
import {
  filterPalette,
  loadPaletteRecents,
  moveSelection,
  recordPaletteRecent,
  type PaletteItem,
} from '../../shared/palette';
import type { SkillDescriptor } from '../../shared/knowledge';
import type { LocalSubagentProfile } from '../../shared/subagents';
import type { McpServerStatus } from '../../shared/mcp';
import type { ModelDescriptor } from '../../shared/models';
import type { WorkspaceFileEntry } from '../../shared/workspaceTools';
import { BUILTIN_AGENTS } from './composer/slashItems';
import { FILES_PANEL_NO_TASK, useAppStore, type SettingsPageId } from '../store/appStore';
import { isTaskBusy, useSessionStore } from '../store/sessionStore';
import { usePreviewStore } from '../store/previewStore';
import { useSettingsStore } from '../store/settingsStore';
import { useTaskContextActions } from './useTaskContextActions';

type RunnableItem = PaletteItem & { run: () => void };

const SETTINGS_PAGES: SettingsPageId[] = [
  'profile',
  'general',
  'myAttention',
  'keyboardShortcuts',
  'appearance',
  'desktopPet',
  'taskRuntime',
  'models',
  'memory',
  'computerUse',
  'builtInBrowser',
  'permissions',
  'network',
  'usage',
  'extensionManagement',
  'agent',
  'hooks',
  'git',
  'worktrees',
  'workspaceIndex',
  'codeSecurity',
  'archived',
];

function focusComposer(): void {
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLTextAreaElement>(
      '[data-testid="composer-drop-zone"] textarea, [data-testid="new-task-drop-zone"] textarea',
    );
    el?.focus();
  });
}

function joinWorkspacePath(root: string, rel: string): string {
  const cleanRoot = root.replace(/[\\/]+$/, '');
  const cleanRel = rel.replace(/^[\\/]+/, '');
  return cleanRoot.includes('\\') ? `${cleanRoot}\\${cleanRel.replace(/\//g, '\\')}` : `${cleanRoot}/${cleanRel}`;
}

/** Ctrl+K / Ctrl+Shift+P: every app action, file, setting, model, MCP, task, skill and agent in one searchable list. */
export const CommandPalette: React.FC = () => {
  const { t } = useTranslation();
  const openModal = useAppStore((s) => s.openModal);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const activeView = useAppStore((s) => s.activeView);
  const tasks = useSessionStore((s) => s.tasks);
  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const customModels = useSettingsStore((s) => s.settings.model.customModels);
  const previewOpen = usePreviewStore((s) => s.open);
  const previewTabCount = usePreviewStore((s) => s.tabs.length);
  const open = openModal === 'commandPalette';
  const activeTask = activeView === 'chat' ? tasks.find((x) => x.id === activeTaskId) ?? null : null;
  const context = useTaskContextActions(activeTask?.id);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [sourcesLoading, setSourcesLoading] = useState(true);
  const [sources, setSources] = useState<{
    skills: SkillDescriptor[];
    agents: LocalSubagentProfile[];
    mcp: McpServerStatus[];
    models: ModelDescriptor[];
    fileRoot: string;
    files: WorkspaceFileEntry[];
  }>({ skills: [], agents: [], mcp: [], models: [], fileRoot: '', files: [] });
  const listRef = useRef<HTMLDivElement>(null);
  const cwd = activeTask?.cwd || workspaces.find((w) => w.id === activeWorkspaceId)?.path;

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setIndex(0);
    setRecentIds(loadPaletteRecents());
    setSourcesLoading(true);
    let cancelled = false;

    const loadInitialFiles = async (): Promise<{ root: string; files: WorkspaceFileEntry[] }> => {
      if (!window.qoder?.files) return { root: '', files: [] };
      try {
        const top = await window.qoder.files.list(cwd);
        const collected: WorkspaceFileEntry[] = top.entries.filter((e) => e.kind === 'file');
        const dirs = top.entries.filter((e) => e.kind === 'dir').slice(0, 6);
        if (dirs.length > 0 && collected.length < 80) {
          const nested = await Promise.all(
            dirs.map((d) => window.qoder.files.list(cwd, d.rel).catch(() => null)),
          );
          for (const res of nested) {
            if (!res) continue;
            for (const entry of res.entries) {
              if (entry.kind === 'file') collected.push(entry);
            }
          }
        }
        return { root: top.root, files: collected.slice(0, 80) };
      } catch {
        return { root: '', files: [] };
      }
    };

    void Promise.all([
      window.qoder?.knowledge?.listSkills(cwd).catch(() => [] as SkillDescriptor[]) ?? Promise.resolve([] as SkillDescriptor[]),
      window.qoder?.subagents?.listLocal(cwd).catch(() => [] as LocalSubagentProfile[]) ?? Promise.resolve([] as LocalSubagentProfile[]),
      window.qoder?.mcp?.list(cwd).catch(() => [] as McpServerStatus[]) ?? Promise.resolve([] as McpServerStatus[]),
      window.qoder?.models?.list().then((r) => r.models).catch(() => [] as ModelDescriptor[]) ?? Promise.resolve([] as ModelDescriptor[]),
      loadInitialFiles(),
    ]).then(([skills, agents, mcp, models, fileRes]) => {
      if (!cancelled) {
        setSources({
          skills,
          agents,
          mcp,
          models,
          fileRoot: fileRes.root,
          files: fileRes.files,
        });
        setSourcesLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, cwd]);

  useEffect(() => {
    if (!open || !window.qoder?.files?.search) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    const needle = trimmed.split(/[\\/]/).pop()?.trim() || trimmed;
    if (needle.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void window.qoder.files
        .search(cwd, needle)
        .then((res) => {
          if (cancelled) return;
          setSources((prev) => {
            const seen = new Set(prev.files.map((f) => f.rel));
            const merged = [...prev.files];
            for (const hit of res.hits) {
              if (hit.kind === 'file' && !seen.has(hit.rel)) {
                seen.add(hit.rel);
                merged.push(hit);
              }
            }
            return {
              ...prev,
              fileRoot: prev.fileRoot || res.root,
              files: merged.slice(0, 120),
            };
          });
        })
        .catch(() => undefined);
    }, 100);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, cwd, query]);

  const items = useMemo<RunnableItem[]>(() => {
    const app = useAppStore.getState();
    const inSettings = activeView === 'settings' ? t('palette.notInSettings') : undefined;
    const taskBlocked = !activeTask ? t('palette.noTask') : isTaskBusy(activeTask) ? t('taskActions.stopFirst') : undefined;
    const toComposer = (text: string) => {
      const sess = useSessionStore.getState();
      if (activeTask) app.navigate('chat', { taskId: activeTask.id });
      else app.navigate('new-task');
      sess.setComposerPrefill(text);
    };
    const commands: RunnableItem[] = [
      { id: 'cmd:new-task', group: 'commands', label: t('palette.newTask'), shortcut: 'Ctrl+N', keywords: ['create', 'task'], run: () => app.navigate('new-task') },
      {
        id: 'cmd:focus-composer',
        group: 'commands',
        label: t('palette.focusComposer'),
        shortcut: 'Ctrl+L',
        keywords: ['input', 'message', 'type'],
        run: () => {
          if (activeView !== 'chat' && activeView !== 'new-task') {
            if (activeTaskId) app.navigate('chat', { taskId: activeTaskId });
            else app.navigate('new-task');
          }
          focusComposer();
        },
      },
      {
        id: 'cmd:files',
        group: 'commands',
        label: t('palette.files'),
        shortcut: 'Ctrl+Alt+E',
        keywords: ['explorer', 'tree'],
        disabledReason: inSettings,
        run: () => app.toggleFilesPanel(activeView === 'chat' && activeTaskId ? activeTaskId : FILES_PANEL_NO_TASK),
      },
      { id: 'cmd:preview-file', group: 'commands', label: t('s25.preview.openFile'), keywords: ['preview', 'eye', 'open', 'view', 'file'], disabledReason: inSettings, run: () => void usePreviewStore.getState().pickAndPreview() },
      {
        id: 'cmd:preview-toggle',
        group: 'commands',
        label: t('palette.previewToggle'),
        shortcut: 'Ctrl+Shift+V',
        keywords: ['preview', 'panel', 'toggle'],
        disabledReason: inSettings,
        run: () => {
          const preview = usePreviewStore.getState();
          if (preview.open) preview.closePanel();
          else void preview.pickAndPreview();
        },
      },
      {
        id: 'cmd:preview-close-all',
        group: 'commands',
        label: t('palette.previewCloseAll'),
        keywords: ['preview', 'close', 'tabs'],
        disabledReason: !previewOpen && previewTabCount === 0 ? t('palette.noPreviewTabs') : undefined,
        run: () => usePreviewStore.getState().closePanel(),
      },
      { id: 'cmd:terminal', group: 'commands', label: t('palette.terminal'), shortcut: 'Ctrl+Shift+J', keywords: ['shell', 'console'], disabledReason: inSettings, run: () => app.toggleTerminalPanel() },
      { id: 'cmd:search', group: 'commands', label: t('palette.search'), shortcut: 'Ctrl+Shift+F', keywords: ['find', 'grep'], run: () => app.setOpenModal('globalSearch') },
      { id: 'cmd:settings', group: 'commands', label: t('palette.settings'), shortcut: 'Ctrl+,', keywords: ['preferences', 'options'], run: () => app.navigate('settings', { settingsTab: 'general' }) },
      { id: 'cmd:shortcuts-help', group: 'commands', label: t('palette.shortcutsHelp'), shortcut: '?', keywords: ['help', 'keys', 'hotkeys'], run: () => app.setOpenModal('shortcutsHelp') },
      { id: 'cmd:right-dock', group: 'commands', label: t('palette.rightDock'), shortcut: 'Ctrl+Alt+B', keywords: ['recap', 'panel'], run: () => app.toggleRightDock() },
      { id: 'cmd:plan-mode', group: 'commands', label: t('palette.planMode'), shortcut: 'Shift+Tab', keywords: ['plan'], run: () => useSessionStore.getState().togglePlanMode() },
      { id: 'cmd:compact', group: 'commands', label: t('taskActions.compact'), shortcut: 'Ctrl+Shift+K', keywords: ['/compact', 'context', 'summarize'], disabledReason: taskBlocked, run: () => void context.compact() },
      { id: 'cmd:clear', group: 'commands', label: t('taskActions.clear'), keywords: ['/clear', 'reset'], disabledReason: taskBlocked, run: () => void context.clear() },
    ];
    const taskItems: RunnableItem[] = tasks
      .filter((x) => !x.archived)
      .slice(0, 80)
      .map((x) => ({
        id: `task:${x.id}`,
        group: 'tasks',
        label: t('palette.openTask', { title: x.title }),
        hint: x.cwd || undefined,
        run: () => {
          useSessionStore.getState().setActiveTaskId(x.id);
          app.navigate('chat', { taskId: x.id });
        },
      }));
    const fileItems: RunnableItem[] = sources.fileRoot
      ? sources.files.map((f) => {
          const absPath = joinWorkspacePath(sources.fileRoot, f.rel);
          return {
            id: `file:${f.rel}`,
            group: 'files',
            label: t('palette.openFile', { rel: f.rel }),
            hint: f.rel,
            keywords: [f.name, f.rel, 'preview'],
            run: () => {
              if (activeView === 'settings') {
                if (activeTaskId) app.navigate('chat', { taskId: activeTaskId });
                else app.navigate('new-task');
              }
              void usePreviewStore.getState().openPreview(absPath);
            },
          };
        })
      : [];
    const settingItems: RunnableItem[] = SETTINGS_PAGES.map((pageId) => {
      const pageLabel = t(`settings.pages.${pageId}`);
      return {
        id: `setting:${pageId}`,
        group: 'settings',
        label: t('palette.openSetting', { name: pageLabel }),
        hint: pageId,
        keywords: ['settings', pageId, pageLabel],
        run: () => app.navigate('settings', { settingsTab: pageId }),
      };
    });
    const seenModels = new Set<string>();
    const modelEntries = [
      ...sources.models.map((m) => ({ id: m.id, label: m.name || m.id, provider: m.providerName || m.providerId })),
      ...customModels.map((m) => ({ id: m.id, label: m.label || m.id, provider: m.providerId })),
    ].filter((m) => !seenModels.has(m.id) && seenModels.add(m.id));
    const modelItems: RunnableItem[] = modelEntries.map((m) => ({
      id: `model:${m.id}`,
      group: 'models',
      label: t('palette.selectModel', { name: m.label }),
      hint: m.provider,
      keywords: [m.id, m.label, m.provider, 'model'],
      run: () => {
        useSessionStore.getState().setSelectedModel(m.id);
        app.pushToast(t('palette.modelSwitched', { name: m.label }), 'info');
      },
    }));
    const mcpItems: RunnableItem[] = sources.mcp.map((s) => ({
      id: `mcp:${s.name}`,
      group: 'mcp',
      label: t('palette.openMcp', { name: s.name }),
      hint: s.state,
      keywords: [s.name, s.state, 'mcp', 'connector'],
      run: () => app.navigate('settings', { settingsTab: 'extensionManagement' }),
    }));
    const skillItems: RunnableItem[] = sources.skills
      .filter((s) => s.enabled)
      .map((s) => ({
        id: `skill:${s.source}:${s.slug}`,
        group: 'skills',
        label: t('palette.runSkill', { name: s.slug }),
        hint: s.description,
        run: () => toComposer(`/${s.slug}`),
      }));
    const agentNames = new Set<string>();
    const agentItems: RunnableItem[] = [
      ...sources.agents.map((a) => ({ name: a.name, description: a.description ?? a.origin })),
      ...BUILTIN_AGENTS.map((a) => ({ name: a.name, description: a.description })),
    ]
      .filter((a) => !agentNames.has(a.name) && agentNames.add(a.name))
      .map((a) => ({
        id: `agent:${a.name}`,
        group: 'agents',
        label: t('palette.runAgent', { name: a.name }),
        hint: a.description,
        run: () => toComposer(`/${a.name}`),
      }));

    const baseItems: RunnableItem[] = [
      ...commands,
      ...taskItems,
      ...fileItems,
      ...settingItems,
      ...modelItems,
      ...mcpItems,
      ...skillItems,
      ...agentItems,
    ];
    const byId = new Map(baseItems.map((it) => [it.id, it]));
    const recentItems: RunnableItem[] = recentIds
      .map((rid) => byId.get(rid))
      .filter((it): it is RunnableItem => Boolean(it && !it.disabledReason))
      .map((it) => ({
        ...it,
        id: `recent:${it.id}`,
        group: 'recent' as const,
      }));

    return [...recentItems, ...baseItems];
  }, [activeView, activeTask, activeTaskId, tasks, sources, customModels, previewOpen, previewTabCount, recentIds, context, t]);

  const visible = useMemo(() => filterPalette(items, query) as RunnableItem[], [items, query]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  if (!open) return null;

  const runItem = (item: RunnableItem | undefined) => {
    if (!item || item.disabledReason) return;
    recordPaletteRecent(item.id);
    setOpenModal('none');
    item.run();
  };

  const listboxId = 'command-palette-listbox';
  const activeOptionId = visible[index] ? `palette-opt-${index}` : undefined;
  let lastGroup: string | null = null;
  return (
    <ModalShell className="modal-card palette-card" testId="command-palette" label={t('palette.placeholder')} onClose={() => setOpenModal('none')}>
        <div className="palette-input-row">
          <Command size={15} className="palette-input-icon" aria-hidden="true" />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeOptionId}
            data-testid="command-palette-input"
            className="palette-input"
            placeholder={t('palette.placeholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIndex((i) => moveSelection(visible.length, i, 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIndex((i) => moveSelection(visible.length, i, -1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runItem(visible[index]);
              }
            }}
          />
        </div>
        <div className="palette-list" ref={listRef} id={listboxId} role="listbox" aria-label={t('palette.placeholder')}>
          {sourcesLoading && (
            <div className="palette-loading" data-testid="palette-loading" role="status">
              {t('s28.palette.loadingSources')}
            </div>
          )}
          {visible.length === 0 && <div className="palette-empty">{t('palette.empty')}</div>}
          {visible.map((item, idx) => {
            const header = item.group !== lastGroup ? t(`palette.groups.${item.group}`) : null;
            lastGroup = item.group;
            return (
              <React.Fragment key={item.id}>
                {header && <div className="palette-group" role="group" aria-label={header} data-testid={`palette-group-${item.group}`}>{header}</div>}
                <button
                  type="button"
                  role="option"
                  id={`palette-opt-${idx}`}
                  aria-selected={idx === index}
                  aria-disabled={Boolean(item.disabledReason)}
                  className="palette-item"
                  data-testid="command-palette-item"
                  data-id={item.id}
                  data-selected={idx === index}
                  data-disabled={Boolean(item.disabledReason)}
                  title={item.disabledReason ?? item.hint}
                  onMouseEnter={() => setIndex(idx)}
                  onClick={() => runItem(item)}
                >
                  <span className="palette-item-label">{item.label}</span>
                  {item.disabledReason ? (
                    <span className="palette-item-reason" data-testid="command-palette-reason">{item.disabledReason}</span>
                  ) : item.shortcut ? (
                    <kbd className="palette-kbd">{item.shortcut}</kbd>
                  ) : item.hint ? (
                    <span className="palette-item-hint">{item.hint}</span>
                  ) : null}
                </button>
              </React.Fragment>
            );
          })}
        </div>
        <div className="palette-footer">{t('palette.hint')}</div>
    </ModalShell>
  );
};
