import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, FolderOpen, Globe, LayoutGrid, Plus, Puzzle, SquareTerminal } from 'lucide-react';
import { useAppStore } from '../store/appStore';
import { useBrowserStore } from '../store/browserStore';
import { activePlugins, startCreatePluginTask, startPluginPromptTask, usePluginsSnapshot } from '../hooks/usePlugins';
import { useFilesPanelKey } from '../hooks/useWorkspaceContext';

type ToolCardProps = {
  icon: React.ReactNode;
  title: string;
  hint?: string;
  testId: string;
  trailing?: React.ReactNode;
  onClick: () => void;
};

function ToolCard({ icon, title, hint, testId, trailing, onClick }: ToolCardProps) {
  return (
    <button type="button" className="tools-card" data-testid={testId} onClick={onClick}>
      <span className="tools-card-icon">{icon}</span>
      <span className="tools-card-text">
        <span className="tools-card-title">{title}</span>
        {hint && <span className="tools-card-hint">{hint}</span>}
      </span>
      {trailing}
    </button>
  );
}

export function WorkspaceToolsButtons() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const filesKey = useFilesPanelKey();
  const filesOpen = useAppStore((s) => Boolean(s.filesPanelByTask[filesKey]));
  const terminalPanel = useAppStore((s) => s.terminalPanel);
  const browserOpen = useBrowserStore((s) => s.open);
  const activeDockSurface = useAppStore((s) => s.activeDockSurface);
  const browserActive = browserOpen && activeDockSurface === 'browser';
  const toggleFilesPanel = useAppStore((s) => s.toggleFilesPanel);
  const setFilesPanelOpen = useAppStore((s) => s.setFilesPanelOpen);
  const toggleTerminalPanel = useAppStore((s) => s.toggleTerminalPanel);
  const setTerminalPanel = useAppStore((s) => s.setTerminalPanel);
  const pushToast = useAppStore((s) => s.pushToast);
  const { snapshot } = usePluginsSnapshot(open);
  const pluginCards = activePlugins(snapshot).flatMap((p) =>
    p.entrypoints.filter((e) => e.kind === 'global').map((e) => ({ plugin: p.id, entry: e })),
  );

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) setMoreOpen(false);
  }, [open]);

  const run = (fn: () => void | Promise<unknown>) => {
    setOpen(false);
    void Promise.resolve(fn()).catch((err) => pushToast(err instanceof Error ? err.message : String(err), 'error'));
  };

  return (
    <div className="tools-buttons titlebar-interactive" ref={wrapRef}>
      <button
        type="button"
        className="titlebar-icon-btn"
        data-active={filesOpen}
        data-testid="titlebar-files-btn"
        title={`${t('tools.files')} (Ctrl+Alt+E)`}
        aria-label={t('tools.files')}
        aria-pressed={filesOpen}
        onClick={() => toggleFilesPanel(filesKey)}
      >
        <FolderOpen size={15} />
      </button>
      <button
        type="button"
        className="titlebar-icon-btn"
        data-active={terminalPanel === 'open'}
        data-testid="titlebar-terminal-btn"
        title={`${t('tools.terminal')} (Ctrl+Shift+J)`}
        aria-label={t('tools.terminal')}
        aria-pressed={terminalPanel === 'open'}
        onClick={toggleTerminalPanel}
      >
        <SquareTerminal size={15} />
      </button>
      <button
        type="button"
        className="titlebar-icon-btn"
        data-active={browserActive}
        data-testid="titlebar-browser-btn"
        title={`${t('tools.browser')} (Ctrl+Shift+B)`}
        aria-label={t('tools.browser')}
        aria-pressed={browserActive}
        onClick={() => void useBrowserStore.getState().togglePanel()}
      >
        <Globe size={15} />
      </button>
      <button
        type="button"
        className="titlebar-icon-btn"
        data-active={open}
        data-testid="titlebar-more-tools-btn"
        title={t('tools.moreTools')}
        aria-label={t('tools.moreTools')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <LayoutGrid size={15} />
      </button>

      {open && (
        <div className="tools-popover" role="menu" data-testid="tools-popover">
          <ToolCard
            testId="tools-card-files"
            icon={<FolderOpen size={17} />}
            title={t('tools.openFiles')}
            hint="Ctrl Alt E"
            onClick={() => run(() => setFilesPanelOpen(filesKey, true))}
          />
          <ToolCard
            testId="tools-card-terminal"
            icon={<SquareTerminal size={17} />}
            title={t('tools.openTerminal')}
            hint="Ctrl Shift J"
            onClick={() => run(() => setTerminalPanel('open'))}
          />
          <ToolCard
            testId="tools-card-browser"
            icon={<Globe size={17} />}
            title={t('tools.openBrowser')}
            hint="Ctrl Shift B"
            onClick={() => run(() => useBrowserStore.getState().openPanel())}
          />
          <ToolCard
            testId="tools-card-more"
            icon={<Puzzle size={17} />}
            title={t('tools.moreTools')}
            trailing={<ChevronDown size={15} className="tools-card-chevron" data-open={moreOpen} />}
            onClick={() => setMoreOpen((v) => !v)}
          />
          {moreOpen && (
            <div className="tools-more" data-testid="tools-more-list">
              {pluginCards.map(({ plugin, entry }) => (
                <button
                  key={`${plugin}:${entry.label}`}
                  type="button"
                  className="menu-item"
                  data-testid={`tools-plugin-${plugin}`}
                  title={entry.description ?? plugin}
                  onClick={() =>
                    run(() =>
                      entry.action === 'open-ui'
                        ? window.qoder.plugins.openUi(plugin).then((r) => {
                            if (!r.ok) throw new Error(r.error ?? 'Cannot open plugin UI');
                          })
                        : startPluginPromptTask(entry.prompt ?? ''),
                    )
                  }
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
                data-testid="tools-create-plugin"
                onClick={() => run(startCreatePluginTask)}
              >
                <span className="menu-item-left">
                  <Plus size={14} />
                  <span>{t('tools.createPlugin')}</span>
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
