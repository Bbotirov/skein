import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, FolderOpen, Globe, Plus, Puzzle, SquareTerminal, Upload } from 'lucide-react';
import qoduckSticker from '../../../resources/branding/Qoduck01-Dwn546pz.webp';
import { hasExternalFileTransfer } from '../../shared/dnd';
import { useAppStore } from '../store/appStore';
import { useBrowserStore } from '../store/browserStore';
import { useSessionStore } from '../store/sessionStore';
import { useFilesPanelKey } from '../hooks/useWorkspaceContext';
import { activePlugins, startCreatePluginTask, startPluginPromptTask, usePluginsSnapshot } from '../hooks/usePlugins';
import { ingestDroppedOrPickedFiles } from '../utils/dndFiles';
import { Composer } from '../components/Composer';
import { BackgroundTasksPill } from '../components/BackgroundTasksPill';
import { HomeAgentSelector } from '../components/HomeAgentSelector';
import { selectionLabel, selectionSystemPrompt } from '../../shared/agents';
import type { WorktreeEligibility } from '../../shared/worktrees';
import { cleanBridgeError, worktreeErrorMessage } from '../utils/worktreeMessages';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const NewTaskView: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useAppStore((s) => s.navigate);
  const filesKey = useFilesPanelKey();
  const setFilesPanelOpen = useAppStore((s) => s.setFilesPanelOpen);
  const setTerminalPanel = useAppStore((s) => s.setTerminalPanel);
  const pushToast = useAppStore((s) => s.pushToast);

  const tasks = useSessionStore((s) => s.tasks);
  const dailyCounts = useSessionStore((s) => s.dailyCounts);
  const createTask = useSessionStore((s) => s.createTask);
  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) ?? null;
  const workspacePath = activeWorkspace?.path ?? '';

  const [taskMode, setTaskMode] = useState<'local' | 'worktree'>('local');
  const [worktreeName, setWorktreeName] = useState('');
  const [eligibility, setEligibility] = useState<WorktreeEligibility | null>(null);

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

  // 52 weeks x 7 days heatmap from real persisted session dates
  const heatmapCols = useMemo(() => {
    const cols: number[][] = [];
    const today = new Date();
    const startDate = new Date(today);
    startDate.setDate(today.getDate() - 52 * 7 + 1);

    for (let w = 0; w < 52; w++) {
      const col: number[] = [];
      for (let d = 0; d < 7; d++) {
        const cur = new Date(startDate);
        cur.setDate(startDate.getDate() + w * 7 + d);
        const key = cur.toISOString().slice(0, 10);
        const count = dailyCounts[key] ?? 0;
        col.push(count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : 3);
      }
      cols.push(col);
    }
    return cols;
  }, [dailyCounts]);

  const tasksCount = tasks.length;
  void tasksCount;

  const cellColor = (level: number): string => {
    if (level === 0) return 'var(--bg-raised)';
    if (level === 1) return 'var(--ok-dim)';
    if (level === 2) return 'rgba(115, 205, 148, 0.48)';
    return 'var(--ok)';
  };

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: '10px 18px 18px' }}>
      {/* Dock and layout toggles live in the task header: the home view has neither a dock nor a transcript. */}
      <div style={{ height: 28 }} />

      <div
        data-testid="new-task-drop-zone"
        data-drag-over={dropActive ? 'true' : 'false'}
        className="qv-drop-zone"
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
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          overflowY: 'auto',
          gap: 20,
          position: 'relative',
          borderRadius: 12,
        }}
      >
        {dropActive && (
          <div data-testid="new-task-drop-overlay" className="qv-drop-overlay">
            <Upload size={22} style={{ color: 'var(--accent)' }} />
            <span>{t('composer.dropNewTaskHint')}</span>
          </div>
        )}
        <div className="newtask-stage">
          <div className="newtask-main-col">
            <div style={{ textAlign: 'center', position: 'relative' }}>
              <img
                src={qoduckSticker}
                alt="Qoduck"
                style={{ width: 78, height: 78, objectFit: 'contain', marginBottom: 8, borderRadius: 16 }}
              />
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: '-0.02em' }}>
                {t('home.beyondCoding')}
              </h1>

              <div
                style={{
                  marginTop: 6,
                  fontSize: 15.5,
                  color: 'var(--text-muted)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <span>{t('home.whatCanBuild')}</span>
                <HomeAgentSelector />
                <span>{t('home.helpYouBuild')}</span>
              </div>
            </div>

            {/* Sessions Activity Heatmap Card */}
            <div
              style={{
                width: '100%',
                maxWidth: 680,
                borderRadius: 12,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-container)',
                padding: '16px 20px 14px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 12.5 }}>
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                    {t('home.sessionsTab')}
                  </span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(52, minmax(0, 1fr))', gap: 3 }}>
                {heatmapCols.map((col, wIdx) => (
                  <div key={wIdx} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {col.map((lvl, dIdx) => (
                      <div
                        key={dIdx}
                        style={{
                          width: '100%',
                          aspectRatio: '1 / 1',
                          borderRadius: 2,
                          background: cellColor(lvl),
                        }}
                      />
                    ))}
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 11, color: 'var(--text-faint)', padding: '0 10px' }}>
                {MONTHS.map((m) => (
                  <span key={m}>{m}</span>
                ))}
              </div>
            </div>
          </div>

          <div className="newtask-tools-col" data-testid="newtask-tools-column">
            <button
              type="button"
              className="tools-card newtask-tool-card"
              data-testid="newtask-card-files"
              onClick={() => setFilesPanelOpen(filesKey, true)}
            >
              <span className="tools-card-icon">
                <FolderOpen size={17} />
              </span>
              <span className="tools-card-text">
                <span className="tools-card-title">{t('tools.openFiles')}</span>
                <span className="tools-card-hint">Ctrl Alt E</span>
              </span>
            </button>

            <button
              type="button"
              className="tools-card newtask-tool-card newtask-tool-card--featured"
              data-testid="newtask-card-browser"
              onClick={() =>
                void useBrowserStore
                  .getState()
                  .openPanel()
                  .catch((err) => pushToast(err instanceof Error ? err.message : String(err), 'error'))
              }
            >
              <span className="tools-card-icon newtask-tool-icon--featured">
                <Globe size={17} />
              </span>
              <span className="tools-card-text">
                <span className="tools-card-title">{t('tools.openBrowser')}</span>
                <span className="tools-card-hint">Ctrl T</span>
              </span>
            </button>

            <button
              type="button"
              className="tools-card newtask-tool-card"
              data-testid="newtask-card-terminal"
              onClick={() => setTerminalPanel('open')}
            >
              <span className="tools-card-icon">
                <SquareTerminal size={17} />
              </span>
              <span className="tools-card-text">
                <span className="tools-card-title">{t('tools.openTerminal')}</span>
                <span className="tools-card-hint">Ctrl Shift J</span>
              </span>
            </button>

            <button
              type="button"
              className="tools-card newtask-tool-card"
              data-testid="newtask-card-more"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
            >
              <span className="tools-card-icon">
                <Puzzle size={17} />
              </span>
              <span className="tools-card-text">
                <span className="tools-card-title">{t('tools.moreTools')}</span>
              </span>
              <ChevronDown size={15} className="tools-card-chevron" data-open={moreOpen} />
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
                            if (!r.ok) pushToast(r.error ?? 'Cannot open plugin UI', 'error');
                          })
                        : startPluginPromptTask(entry.prompt ?? '').catch((err) =>
                            pushToast(err instanceof Error ? err.message : String(err), 'error'),
                          ));
                    }}
                  >
                    <span className="menu-item-left">
                      <Puzzle size={14} />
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
                    <Plus size={14} />
                    <span>{t('tools.createPlugin')}</span>
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div style={{ width: '100%' }}>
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
            // S22a-A: creation failed (e.g. git worktree add) — the draft stays in the composer.
            throw new Error(taskMode === 'worktree' ? worktreeErrorMessage(t, err) : cleanBridgeError(err), { cause: err });
          }
        }}
      />
      </div>
    </div>
  );
};
