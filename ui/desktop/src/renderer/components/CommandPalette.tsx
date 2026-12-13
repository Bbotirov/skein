import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalShell } from './ui/Modal';
import { Command } from 'lucide-react';
import { filterPalette, moveSelection, type PaletteItem } from '../../shared/palette';
import type { SkillDescriptor } from '../../shared/knowledge';
import type { LocalSubagentProfile } from '../../shared/subagents';
import { BUILTIN_AGENTS } from './composer/slashItems';
import { FILES_PANEL_NO_TASK, useAppStore } from '../store/appStore';
import { isTaskBusy, useSessionStore } from '../store/sessionStore';
import { usePreviewStore } from '../store/previewStore';
import { useTaskContextActions } from './useTaskContextActions';

type RunnableItem = PaletteItem & { run: () => void };

function focusComposer(): void {
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLTextAreaElement>(
      '[data-testid="composer-drop-zone"] textarea, [data-testid="new-task-drop-zone"] textarea',
    );
    el?.focus();
  });
}

/** Ctrl+K / Ctrl+Shift+P: every app action, task, skill and agent in one searchable list. */
export const CommandPalette: React.FC = () => {
  const { t } = useTranslation();
  const openModal = useAppStore((s) => s.openModal);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const activeView = useAppStore((s) => s.activeView);
  const tasks = useSessionStore((s) => s.tasks);
  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const open = openModal === 'commandPalette';
  const activeTask = activeView === 'chat' ? tasks.find((x) => x.id === activeTaskId) ?? null : null;
  const context = useTaskContextActions(activeTask?.id);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [sources, setSources] = useState<{ skills: SkillDescriptor[]; agents: LocalSubagentProfile[] }>({ skills: [], agents: [] });
  const listRef = useRef<HTMLDivElement>(null);
  const cwd = activeTask?.cwd || workspaces.find((w) => w.id === activeWorkspaceId)?.path;

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setIndex(0);
    let cancelled = false;
    void Promise.all([
      window.qoder?.knowledge?.listSkills(cwd).catch(() => [] as SkillDescriptor[]) ?? Promise.resolve([] as SkillDescriptor[]),
      window.qoder?.subagents?.listLocal(cwd).catch(() => [] as LocalSubagentProfile[]) ?? Promise.resolve([] as LocalSubagentProfile[]),
    ]).then(([skills, agents]) => {
      if (!cancelled) setSources({ skills, agents });
    });
    return () => {
      cancelled = true;
    };
  }, [open, cwd]);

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
      { id: 'cmd:terminal', group: 'commands', label: t('palette.terminal'), shortcut: 'Ctrl+Shift+J', keywords: ['shell', 'console'], disabledReason: inSettings, run: () => app.toggleTerminalPanel() },
      { id: 'cmd:search', group: 'commands', label: t('palette.search'), shortcut: 'Ctrl+Shift+F', keywords: ['find', 'grep'], run: () => app.setOpenModal('globalSearch') },
      { id: 'cmd:settings', group: 'commands', label: t('palette.settings'), shortcut: 'Ctrl+,', keywords: ['preferences', 'options'], run: () => app.navigate('settings', { settingsTab: 'general' }) },
      { id: 'cmd:right-dock', group: 'commands', label: t('palette.rightDock'), shortcut: 'Ctrl+Alt+B', keywords: ['recap', 'panel'], run: () => app.toggleRightDock() },
      { id: 'cmd:plan-mode', group: 'commands', label: t('palette.planMode'), shortcut: 'Shift+Tab', keywords: ['plan'], run: () => useSessionStore.getState().togglePlanMode() },
      { id: 'cmd:compact', group: 'commands', label: t('taskActions.compact'), keywords: ['/compact', 'context', 'summarize'], disabledReason: taskBlocked, run: () => void context.compact() },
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
    return [...commands, ...taskItems, ...skillItems, ...agentItems];
  }, [activeView, activeTask, activeTaskId, tasks, sources, context, t]);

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
    setOpenModal('none');
    item.run();
  };

  let lastGroup: string | null = null;
  return (
    <ModalShell className="modal-card palette-card" testId="command-palette" label={t('palette.placeholder')} onClose={() => setOpenModal('none')}>
        <div className="palette-input-row">
          <Command size={15} style={{ color: 'var(--text-muted)' }} />
          <input
            autoFocus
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
        <div className="palette-list" ref={listRef} role="listbox">
          {visible.length === 0 && <div className="palette-empty">{t('palette.empty')}</div>}
          {visible.map((item, idx) => {
            const header = item.group !== lastGroup ? t(`palette.groups.${item.group}`) : null;
            lastGroup = item.group;
            return (
              <React.Fragment key={item.id}>
                {header && <div className="palette-group">{header}</div>}
                <button
                  type="button"
                  role="option"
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
