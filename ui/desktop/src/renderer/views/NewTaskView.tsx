import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Eye, EyeOff, FolderOpen, Globe, Loader2, Plus, Puzzle, SquareTerminal, Upload } from 'lucide-react';
import qoduckSticker from '../../../resources/branding/Qoduck01-Dwn546pz.webp';
import { hasExternalFileTransfer } from '../../shared/dnd';
import { useAppStore } from '../store/appStore';
import { useBrowserStore } from '../store/browserStore';
import { useSessionStore } from '../store/sessionStore';
import { useSettingsStore } from '../store/settingsStore';
import { useFilesPanelKey } from '../hooks/useWorkspaceContext';
import { activePlugins, startCreatePluginTask, startPluginPromptTask, usePluginsSnapshot } from '../hooks/usePlugins';
import { ingestDroppedOrPickedFiles } from '../utils/dndFiles';
import { Composer } from '../components/Composer';
import { BackgroundTasksPill } from '../components/BackgroundTasksPill';
import { HomeAgentSelector } from '../components/HomeAgentSelector';
import { DEFAULT_SHORTCUTS } from '../settings/VoiceAndAttentionPanels';
import { UserMessage } from '../components/transcript/UserMessage';
import { selectionLabel, selectionSystemPrompt } from '../../shared/agents';
import type { MessageAttachment } from '../../shared/chat';
import type { WorktreeEligibility } from '../../shared/worktrees';
import { cleanBridgeError, worktreeErrorMessage } from '../utils/worktreeMessages';

const ACTIVITY_PREF_KEY = 'skein.ui.newTask.activityCollapsed';

interface LaunchingPrompt {
  text: string;
  attachments: MessageAttachment[];
}

interface ActivityCell {
  key: string;
  count: number;
  level: number;
  title: string;
}

function readActivityOpen(): boolean {
  try {
    return window.localStorage.getItem(ACTIVITY_PREF_KEY) !== '1';
  } catch {
    return true;
  }
}

export const NewTaskView: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useAppStore((s) => s.navigate);
  const filesKey = useFilesPanelKey();
  const setFilesPanelOpen = useAppStore((s) => s.setFilesPanelOpen);
  const setTerminalPanel = useAppStore((s) => s.setTerminalPanel);
  const pushToast = useAppStore((s) => s.pushToast);

  const dailyCounts = useSessionStore((s) => s.dailyCounts);
  const createTask = useSessionStore((s) => s.createTask);
  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) ?? null;
  const workspacePath = activeWorkspace?.path ?? '';
  const shortcutOverrides = useSettingsStore((s) => s.settings.shortcuts);

  const [taskMode, setTaskMode] = useState<'local' | 'worktree'>('local');
  const [worktreeName, setWorktreeName] = useState('');
  const [eligibility, setEligibility] = useState<WorktreeEligibility | null>(null);
  const [activityOpen, setActivityOpen] = useState<boolean>(readActivityOpen);

  useEffect(() => {
    let alive = true;
    setEligibility(null);
    if (!window.qoder?.worktrees) {
      setEligibility({ eligible: false, reason: 'notFound' });
      setTaskMode((prev) => (prev === 'worktree' ? 'local' : prev));
      return;
    }
    void window.qoder.worktrees
      .check(workspacePath)
      .then((res) => {
        if (!alive) return;
        setEligibility(res);
        if (!res.eligible) setTaskMode((prev) => (prev === 'worktree' ? 'local' : prev));
      })
      .catch(() => {
        if (!alive) return;
        setEligibility({ eligible: false, reason: 'notGit' });
        setTaskMode((prev) => (prev === 'worktree' ? 'local' : prev));
      });
    return () => {
      alive = false;
    };
  }, [workspacePath]);

  const worktreeReason = eligibility?.reason
    ? t(`s22a.worktrees.reason${eligibility.reason.charAt(0).toUpperCase()}${eligibility.reason.slice(1)}`)
    : undefined;

  const [launching, setLaunching] = useState<LaunchingPrompt | null>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const [dropActive, setDropActive] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const dropDepthRef = useRef(0);
  const { snapshot: pluginsSnapshot } = usePluginsSnapshot(moreOpen);
  const pluginCards = activePlugins(pluginsSnapshot).flatMap((p) =>
    p.entrypoints.filter((e) => e.kind === 'global').map((e) => ({ plugin: p.id, entry: e })),
  );

  useEffect(() => {
    const resetDrag = () => {
      dropDepthRef.current = 0;
      setDropActive(false);
    };
    window.addEventListener('dragend', resetDrag);
    window.addEventListener('drop', resetDrag);
    return () => {
      window.removeEventListener('dragend', resetDrag);
      window.removeEventListener('drop', resetDrag);
    };
  }, []);

  const monthLabels = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(i18n.language || 'en', { month: 'short' });
    return Array.from({ length: 12 }, (_, i) => fmt.format(new Date(2024, i, 1)));
  }, [i18n.language]);

  // 52 weeks x 7 days heatmap from real persisted session dates
  const activity = useMemo(() => {
    const cols: ActivityCell[][] = [];
    const today = new Date();
    const startDate = new Date(today);
    startDate.setDate(today.getDate() - 52 * 7 + 1);
    const dayFmt = new Intl.DateTimeFormat(i18n.language || 'en', { month: 'short', day: 'numeric' });
    let total = 0;
    let activeDays = 0;

    for (let w = 0; w < 52; w++) {
      const col: ActivityCell[] = [];
      for (let d = 0; d < 7; d++) {
        const cur = new Date(startDate);
        cur.setDate(startDate.getDate() + w * 7 + d);
        const key = cur.toISOString().slice(0, 10);
        const count = dailyCounts[key] ?? 0;
        if (count > 0) {
          total += count;
          activeDays += 1;
        }
        const level = count === 0 ? 0 : count === 1 ? 1 : count <= 2 ? 2 : count <= 4 ? 3 : 4;
        col.push({ key, count, level, title: t('s28.newTask.activityCell', { date: dayFmt.format(cur), count }) });
      }
      cols.push(col);
    }
    return { cols, total, activeDays };
  }, [dailyCounts, i18n.language, t]);

  const shortcutHint = (id: string): string => {
    const def = DEFAULT_SHORTCUTS.find((item) => item.id === id);
    const combo = shortcutOverrides?.[id] || def?.defaultCombo || '';
    return combo.replace(/\+/g, ' ');
  };

  const toggleActivity = () => {
    setActivityOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(ACTIVITY_PREF_KEY, next ? '0' : '1');
      } catch {
        // storage unavailable: keep the in-memory state
      }
      return next;
    });
  };

  return (
    <div className="s28-home-view" data-launching={launching ? 'true' : undefined}>
      <div
        data-testid="new-task-drop-zone"
        data-drag-over={dropActive ? 'true' : 'false'}
        className="qv-drop-zone s28-home-drop"
        onDragEnter={(e) => {
          if (!hasExternalFileTransfer(e.dataTransfer?.types)) return;
          e.preventDefault();
          e.stopPropagation();
          dropDepthRef.current += 1;
          setDropActive(true);
        }}
        onDragOver={(e) => {
          if (!hasExternalFileTransfer(e.dataTransfer?.types)) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
          if (!dropActive) setDropActive(true);
        }}
        onDragLeave={(e) => {
          if (!hasExternalFileTransfer(e.dataTransfer?.types)) return;
          e.preventDefault();
          e.stopPropagation();
          dropDepthRef.current = Math.max(0, dropDepthRef.current - 1);
          if (dropDepthRef.current === 0) setDropActive(false);
        }}
        onDrop={(e) => {
          const files = e.dataTransfer?.files;
          if (!hasExternalFileTransfer(e.dataTransfer?.types) && (!files || files.length === 0)) {
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          dropDepthRef.current = 0;
          setDropActive(false);
          if (files && files.length > 0) {
            void ingestDroppedOrPickedFiles(files);
          }
        }}
      >
        {dropActive && (
          <div data-testid="new-task-drop-overlay" className="qv-drop-overlay">
            <Upload size={22} aria-hidden="true" />
            <span>{t('composer.dropNewTaskHint')}</span>
          </div>
        )}
        <div className="s28-home-scroll">
          <div className="s28-home-inner">
            <header className="s28-home-hero">
              <img src={qoduckSticker} alt={t('s28.newTask.duckAlt')} className="s28-home-duck" />
              <h1 className="s28-home-title">{t('home.beyondCoding')}</h1>
              <div className="s28-home-subtitle">
                <span>{t('home.whatCanBuild')}</span>
                <HomeAgentSelector />
                <span>{t('home.helpYouBuild')}</span>
              </div>
            </header>

            {launching && (
              <div className="s28-home-launch" data-testid="home-launching">
                <UserMessage text={launching.text} attachments={launching.attachments} />
                <p className="s28-home-launch-status" role="status">
                  <Loader2 size={14} className="spin" aria-hidden="true" />
                  {t(taskMode === 'worktree' ? 's31.home.launchingWorktree' : 's31.home.launching')}
                </p>
              </div>
            )}

            <div className="s28-home-composer" ref={composerRef} inert={launching !== null}>
              <BackgroundTasksPill />
              <Composer
                mode="new-task"
                taskMode={taskMode}
                onTaskModeChange={setTaskMode}
                worktreeEligible={eligibility?.eligible === true}
                worktreeChecking={eligibility === null}
                worktreeReason={worktreeReason}
                worktreeName={worktreeName}
                onWorktreeNameChange={setWorktreeName}
                onSend={async (prompt, attachments) => {
                  const selection = useAppStore.getState().homeSelection;
                  setLaunching({ text: prompt, attachments: attachments ?? [] });
                  try {
                    const created = await createTask(prompt, {
                      ...(selection
                        ? { systemPrompt: selectionSystemPrompt(selection), agentLabel: selectionLabel(selection) }
                        : {}),
                      attachments,
                      ...(taskMode === 'worktree' ? { worktree: { name: worktreeName.trim() || undefined } } : {}),
                    });
                    if (selection) useAppStore.getState().setHomeSelection(null);
                    navigate('chat', { taskId: created.id });
                  } catch (err) {
                    setLaunching(null);
                    // `inert` took the focus away; the draft is still there, so typing must go on from it.
                    requestAnimationFrame(() => composerRef.current?.querySelector('textarea')?.focus());
                    // S22a-A: creation failed (e.g. git worktree add) — the draft stays in the composer.
                    throw new Error(taskMode === 'worktree' ? worktreeErrorMessage(t, err) : cleanBridgeError(err), { cause: err });
                  }
                }}
              />
            </div>

            <div className="newtask-tools-col s28-home-tools" data-testid="newtask-tools-column">
              <button
                type="button"
                className="tools-card newtask-tool-card s28-home-tool-card"
                data-testid="newtask-card-files"
                onClick={() => setFilesPanelOpen(filesKey, true)}
              >
                <span className="tools-card-icon">
                  <FolderOpen size={17} aria-hidden="true" />
                </span>
                <span className="tools-card-text">
                  <span className="tools-card-title">{t('tools.openFiles')}</span>
                  <span className="tools-card-hint">{shortcutHint('tools.files')}</span>
                </span>
              </button>

              <button
                type="button"
                className="tools-card newtask-tool-card s28-home-tool-card"
                data-testid="newtask-card-browser"
                onClick={() =>
                  void useBrowserStore
                    .getState()
                    .openPanel()
                    .catch((err) => pushToast(err instanceof Error ? err.message : String(err), 'error'))
                }
              >
                <span className="tools-card-icon">
                  <Globe size={17} aria-hidden="true" />
                </span>
                <span className="tools-card-text">
                  <span className="tools-card-title">{t('tools.openBrowser')}</span>
                  <span className="tools-card-hint">{shortcutHint('tools.browser')}</span>
                </span>
              </button>

              <button
                type="button"
                className="tools-card newtask-tool-card s28-home-tool-card"
                data-testid="newtask-card-terminal"
                onClick={() => setTerminalPanel('open')}
              >
                <span className="tools-card-icon">
                  <SquareTerminal size={17} aria-hidden="true" />
                </span>
                <span className="tools-card-text">
                  <span className="tools-card-title">{t('tools.openTerminal')}</span>
                  <span className="tools-card-hint">{shortcutHint('tools.terminal')}</span>
                </span>
              </button>

              <button
                type="button"
                className="tools-card newtask-tool-card s28-home-tool-card"
                data-testid="newtask-card-more"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
              >
                <span className="tools-card-icon">
                  <Puzzle size={17} aria-hidden="true" />
                </span>
                <span className="tools-card-text">
                  <span className="tools-card-title">{t('tools.moreTools')}</span>
                </span>
                <ChevronDown size={15} className="tools-card-chevron" data-open={moreOpen} aria-hidden="true" />
              </button>

              {moreOpen && (
                <div className="tools-more newtask-tools-more" data-testid="newtask-more-list">
                  {pluginCards.map(({ plugin, entry }) => (
                    <button
                      key={`${plugin}:${entry.label}`}
                      type="button"
                      className="menu-item"
                      data-testid={`newtask-plugin-${plugin}`}
                      title={entry.description ?? plugin}
                      onClick={() => {
                        setMoreOpen(false);
                        void (entry.action === 'open-ui'
                          ? window.qoder.plugins.openUi(plugin).then((r) => {
                              if (!r.ok) pushToast(r.error ?? t('s28.plugin.openUiError'), 'error');
                            })
                          : startPluginPromptTask(entry.prompt ?? '').catch((err) =>
                              pushToast(err instanceof Error ? err.message : String(err), 'error'),
                            ));
                      }}
                    >
                      <span className="menu-item-left">
                        <Puzzle size={14} aria-hidden="true" />
                        <span>{entry.label}</span>
                      </span>
                      <span className="menu-shortcut">{plugin}</span>
                    </button>
                  ))}
                  {pluginCards.length > 0 && <div className="menu-separator" />}
                  <button
                    type="button"
                    className="menu-item"
                    data-testid="newtask-create-plugin"
                    onClick={() => {
                      setMoreOpen(false);
                      void startCreatePluginTask().catch((err) =>
                        pushToast(err instanceof Error ? err.message : String(err), 'error'),
                      );
                    }}
                  >
                    <span className="menu-item-left">
                      <Plus size={14} aria-hidden="true" />
                      <span>{t('tools.createPlugin')}</span>
                    </span>
                  </button>
                </div>
              )}
            </div>

            <section className="s28-home-activity" aria-labelledby="s28-activity-title">
              <div className="s28-home-activity-head">
                <div className="s28-home-activity-copy">
                  <h2 id="s28-activity-title" className="s28-home-activity-title">
                    {t('s28.newTask.activityTitle')}
                  </h2>
                  <p className="s28-home-activity-summary">
                    {t('s28.newTask.activitySummary', { count: activity.total, days: activity.activeDays })}
                  </p>
                </div>
                <button
                  type="button"
                  className="s28-home-activity-toggle"
                  data-testid="newtask-activity-toggle"
                  aria-expanded={activityOpen}
                  aria-controls="s28-activity-body"
                  aria-label={t('s28.newTask.activityToggle')}
                  title={t('s28.newTask.activityToggle')}
                  onClick={toggleActivity}
                >
                  {activityOpen ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                </button>
              </div>
              <div id="s28-activity-body" className="s28-activity-body" hidden={!activityOpen}>
                <div className="s28-activity-scroll">
                  <div className="s28-activity-frame">
                    <div className="s28-activity-months" aria-hidden="true">
                      {monthLabels.map((label, idx) => (
                        <span key={idx}>{label}</span>
                      ))}
                    </div>
                    <div
                      className="s28-activity-grid"
                      role="img"
                      aria-label={t('s28.newTask.activityTitle') + ': ' + t('s28.newTask.activitySummary', { count: activity.total, days: activity.activeDays })}
                    >
                      {activity.cols.map((col, wIdx) => (
                        <div key={wIdx} className="s28-activity-col">
                          {col.map((cell) => (
                            <span
                              key={cell.key}
                              className="s28-activity-cell"
                              data-level={cell.level}
                              title={cell.title}
                              aria-label={cell.title}
                            />
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="s28-activity-legend" aria-hidden="true">
                  <span>{t('home.heatmapLess')}</span>
                  {[1, 2, 3, 4].map((level) => (
                    <span key={level} className="s28-activity-cell" data-level={level} />
                  ))}
                  <span>{t('home.heatmapMore')}</span>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
