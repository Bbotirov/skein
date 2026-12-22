import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, Copy, History, Play, Plus, SquareTerminal, Trash2, X } from 'lucide-react';
import type { TerminalShellProfile } from '../../shared/workspaceTools';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { useAppStore } from '../store/appStore';
import { useSettingsStore } from '../store/settingsStore';
import { attachTerminal, ensureTerminalEvents, useTerminalStore, type TerminalTab } from '../store/terminalStore';
import { Select } from './ui/Select';

const XTERM_DARK = {
  background: '#141517',
  foreground: '#e6e6e3',
  cursor: '#73cd94',
  selectionBackground: '#3a4a40',
  black: '#1d1f21',
  brightBlack: '#6b6f75',
};

const XTERM_LIGHT = {
  background: '#fafaf8',
  foreground: '#1f2328',
  cursor: '#1f7a4d',
  selectionBackground: '#c9dccf',
  black: '#1f2328',
  brightBlack: '#57606a',
  white: '#d0d7de',
  brightWhite: '#f6f8fa',
};

/** S25 J-P1: Settings → Appearance → Terminal theme; "follow" uses the app's light/dark mode. */
export function xtermThemeFor(terminalTheme: 'follow' | 'dark' | 'light', themeMode: string) {
  const mode = terminalTheme === 'follow' ? (themeMode === 'light' ? 'light' : 'dark') : terminalTheme;
  return mode === 'light' ? XTERM_LIGHT : XTERM_DARK;
}

const TERMINAL_HISTORY_KEY = 'skein.terminalHistory';
const MAX_HISTORY = 25;

function loadTerminalHistory(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(TERMINAL_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
  } catch {
    return [];
  }
}

function saveTerminalHistory(items: string[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(TERMINAL_HISTORY_KEY, JSON.stringify(items.slice(0, MAX_HISTORY)));
    }
  } catch {
    // Ignore storage errors
  }
}

function XtermView({
  tab,
  visible,
  onCommandSubmitted,
}: {
  tab: TerminalTab;
  visible: boolean;
  onCommandSubmitted?: (cmd: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const lineBufferRef = useRef('');
  const onCommandSubmittedRef = useRef(onCommandSubmitted);
  onCommandSubmittedRef.current = onCommandSubmitted;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const term = new Terminal({
      fontFamily: 'Cascadia Mono, Consolas, ui-monospace, monospace',
      fontSize: 13,
      cursorBlink: true,
      scrollback: 5000,
      allowProposedApi: false,
      theme: (() => {
        const a = useSettingsStore.getState().settings.appearance;
        return xtermThemeFor(a.terminalTheme, a.themeMode);
      })(),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    const linkProvider = term.registerLinkProvider({
      provideLinks: (bufferLineNumber, callback) => {
        const line = term.buffer.active.getLine(bufferLineNumber - 1);
        if (!line) {
          callback(undefined);
          return;
        }
        const text = line.translateToString();
        const urlRe = /https?:\/\/[^\s"'<>()]+/gi;
        const links: Array<{
          range: { start: { x: number; y: number }; end: { x: number; y: number } };
          text: string;
          activate: () => void;
        }> = [];
        let m: RegExpExecArray | null;
        while ((m = urlRe.exec(text)) !== null) {
          const url = m[0].replace(/[.,;:!?]+$/, '');
          links.push({
            range: {
              start: { x: m.index + 1, y: bufferLineNumber },
              end: { x: m.index + url.length, y: bufferLineNumber },
            },
            text: url,
            activate: () => {
              void window.qoder.app.openExternal(url, { preferInApp: true });
            },
          });
        }
        callback(links.length > 0 ? links : undefined);
      },
    });
    host.dataset.terminalTheme = term.options.theme === XTERM_LIGHT ? 'light' : 'dark';
    termRef.current = term;
    fitRef.current = fit;

    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.shiftKey && (e.key === 'J' || e.key === 'j')) return false;
      if (ctrl && e.altKey && (e.key === 'E' || e.key === 'e')) return false;
      if (ctrl && (e.key === 'c' || e.key === 'C') && term.hasSelection()) {
        void navigator.clipboard.writeText(term.getSelection());
        term.clearSelection();
        return false;
      }
      // Let the browser fire a paste event; xterm forwards pasted text to the shell.
      if (ctrl && (e.key === 'v' || e.key === 'V')) return false;
      return true;
    });

    const unsubTheme = useSettingsStore.subscribe((st) => {
      const next = xtermThemeFor(st.settings.appearance.terminalTheme, st.settings.appearance.themeMode);
      if (term.options.theme !== next) term.options.theme = next;
      host.dataset.terminalTheme = next === XTERM_LIGHT ? 'light' : 'dark';
    });
    const unsub = attachTerminal(tab.id, (data) => term.write(data));
    const input = term.onData((data) => {
      for (const ch of data) {
        if (ch === '\r' || ch === '\n') {
          const submitted = lineBufferRef.current.trim();
          lineBufferRef.current = '';
          if (submitted && onCommandSubmittedRef.current) onCommandSubmittedRef.current(submitted);
        } else if (ch === '\u007f' || ch === '\b') {
          lineBufferRef.current = lineBufferRef.current.slice(0, -1);
        } else if (ch === '\u0003') {
          lineBufferRef.current = '';
        } else if (ch >= ' ') {
          lineBufferRef.current += ch;
        }
      }
      void window.qoder.terminal.write(tab.id, data);
    });
    const resize = term.onResize(({ cols, rows }) => void window.qoder.terminal.resize(tab.id, cols, rows));

    const ro = new ResizeObserver(() => {
      if (host.offsetWidth > 0 && host.offsetHeight > 0) {
        try {
          fit.fit();
        } catch {
          // host detached mid-resize
        }
      }
    });
    ro.observe(host);

    return () => {
      ro.disconnect();
      linkProvider.dispose();
      unsubTheme();
      unsub();
      input.dispose();
      resize.dispose();
      term.dispose();
      termRef.current = null;
    };
  }, [tab.id]);

  useEffect(() => {
    if (!visible) return;
    requestAnimationFrame(() => {
      try {
        fitRef.current?.fit();
      } catch {
        // not laid out yet
      }
      termRef.current?.focus();
    });
  }, [visible]);

  return (
    <div
      ref={hostRef}
      className="terminal-xterm"
      data-testid="terminal-xterm"
      data-terminal-id={tab.id}
      style={{ display: visible ? 'block' : 'none' }}
    />
  );
}

type Props = { cwd: string };

export function TerminalPanel({ cwd }: Props) {
  const { t } = useTranslation();
  const panel = useAppStore((s) => s.terminalPanel);
  const height = useAppStore((s) => s.terminalHeight);
  const setPanel = useAppStore((s) => s.setTerminalPanel);
  const setHeight = useAppStore((s) => s.setTerminalHeight);
  const pushToast = useAppStore((s) => s.pushToast);
  const tabs = useTerminalStore((s) => s.tabs);
  const activeId = useTerminalStore((s) => s.activeId);
  const creating = useRef(false);
  const [profile, setProfile] = useState<TerminalShellProfile>('default');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<string[]>(() => loadTerminalHistory());

  const recordCommand = useCallback((cmd: string) => {
    const clean = cmd.trim();
    if (!clean) return;
    setHistory((prev) => {
      const next = [clean, ...prev.filter((item) => item !== clean)].slice(0, MAX_HISTORY);
      saveTerminalHistory(next);
      return next;
    });
  }, []);

  const newTerminal = useCallback(
    async (explicitProfile?: TerminalShellProfile) => {
      if (creating.current) return;
      creating.current = true;
      try {
        const info = await window.qoder.terminal.create({
          cwd,
          cols: 100,
          rows: 24,
          profile: explicitProfile ?? profile,
        });
        useTerminalStore.getState().addTab(info);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : String(err), 'error');
      } finally {
        creating.current = false;
      }
    },
    [cwd, profile, pushToast],
  );

  useEffect(() => {
    ensureTerminalEvents();
    // After a window reload the shells are still alive in main: adopt them instead of orphaning them.
    void window.qoder.terminal.list().then((live) => {
      const store = useTerminalStore.getState();
      for (const info of live) if (!store.tabs.some((x) => x.id === info.id)) store.addTab(info);
      if (live.length > 0 && useAppStore.getState().terminalPanel === 'closed') setPanel('minimized');
    });
  }, [setPanel]);

  useEffect(() => {
    if (panel === 'open' && useTerminalStore.getState().tabs.length === 0) void newTerminal();
  }, [panel, newTerminal]);

  const killTab = async (id: string) => {
    await window.qoder.terminal.kill(id);
    useTerminalStore.getState().removeTab(id);
    if (useTerminalStore.getState().tabs.length === 0) setPanel('closed');
  };

  const closePanel = async () => {
    const ids = useTerminalStore.getState().tabs.map((x) => x.id);
    await Promise.all(ids.map((id) => window.qoder.terminal.kill(id)));
    useTerminalStore.getState().clear();
    setPanel('closed');
  };

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    const onMove = (ev: PointerEvent) => setHeight(startH + (startY - ev.clientY));
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  if (panel === 'closed') return null;
  const minimized = panel === 'minimized';
  const active = tabs.find((x) => x.id === activeId) ?? tabs[0];
  const displayCwd = active?.cwd || cwd;
  const shortCwd = displayCwd ? displayCwd.split(/[\\/]/).filter(Boolean).slice(-2).join('/') || displayCwd : '';

  const copyCwd = async () => {
    if (!displayCwd) return;
    try {
      await navigator.clipboard.writeText(displayCwd);
      pushToast(t('s26.terminal.cwdCopied'), 'info');
    } catch {
      pushToast(displayCwd, 'info');
    }
  };

  const runSelection = () => {
    const selected = window.getSelection()?.toString().trim() ?? '';
    if (!selected) {
      pushToast(t('s26.terminal.noSelection'), 'info');
      return;
    }
    if (!active) {
      pushToast(t('s26.terminal.noActiveTab'), 'info');
      return;
    }
    if (minimized) setPanel('open');
    recordCommand(selected);
    void window.qoder.terminal.write(active.id, `${selected}\r`);
    pushToast(t('s26.terminal.ranSelection'), 'success');
  };

  const replayHistory = (cmd: string) => {
    setHistoryOpen(false);
    if (!active) return;
    if (minimized) setPanel('open');
    recordCommand(cmd);
    void window.qoder.terminal.write(active.id, `${cmd}\r`);
  };

  return (
    <section
      className="terminal-panel"
      data-testid="terminal-panel"
      data-state={panel}
      style={{ height: minimized ? undefined : height }}
      aria-label={t('tools.terminal')}
    >
      {!minimized && (
        <div
          className="terminal-resizer"
          data-testid="terminal-resizer"
          role="separator"
          aria-orientation="horizontal"
          tabIndex={0}
          aria-label={t('s28.terminal.resize')}
          aria-valuemin={120}
          aria-valuemax={720}
          aria-valuenow={Math.round(height)}
          onPointerDown={startResize}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setHeight(Math.min(720, height + 24));
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setHeight(Math.max(120, height - 24));
            } else if (e.key === 'Home') {
              e.preventDefault();
              setHeight(120);
            } else if (e.key === 'End') {
              e.preventDefault();
              setHeight(720);
            }
          }}
        />
      )}
      <div className="terminal-bar">
        <div
          className="terminal-tabs"
          role="tablist"
          aria-label={t('tools.terminal')}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
            if (tabs.length === 0) return;
            const currentIndex = Math.max(0, tabs.findIndex((x) => x.id === active?.id));
            const nextIndex =
              e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? tabs.length - 1
                  : (currentIndex + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
            e.preventDefault();
            useTerminalStore.getState().setActive(tabs[nextIndex].id);
            requestAnimationFrame(() => {
              e.currentTarget.querySelectorAll<HTMLElement>('[data-testid="terminal-tab"]')[nextIndex]?.focus();
            });
          }}
        >
          {tabs.map((tab) => (
            <div
              key={tab.id}
              className="terminal-tab"
              data-active={tab.id === active?.id}
              data-testid="terminal-tab"
              role="tab"
              id={`terminal-tab-${tab.id}`}
              aria-controls="terminal-tabpanel"
              aria-selected={tab.id === active?.id}
              tabIndex={tab.id === active?.id ? 0 : -1}
            >
              <button type="button" className="terminal-tab-label" title={`${tab.shell} · ${tab.cwd}`} onClick={() => { useTerminalStore.getState().setActive(tab.id); if (minimized) setPanel('open'); }}>
                <SquareTerminal size={13} aria-hidden="true" />
                <span>{tab.title}</span>
                {tab.profile && tab.profile !== 'default' && <span className="terminal-profile-badge">{tab.profile}</span>}
                {!tab.pty && <span className="terminal-limited">{t('tools.limitedTerminal')}</span>}
                {tab.exitCode !== undefined && <span className="terminal-limited">{t('s31.misc.exitCode', { code: tab.exitCode })}</span>}
              </button>
              <button type="button" className="terminal-tab-close" aria-label={t('tools.killTerminal')} title={t('tools.killTerminal')} data-testid="terminal-tab-kill" onClick={() => void killTab(tab.id)}>
                <X size={11} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
        <div className="terminal-actions" style={{ position: 'relative' }}>
          {shortCwd && (
            <button
              type="button"
              className="terminal-cwd-chip"
              data-testid="terminal-cwd-chip"
              title={t('s26.terminal.copyCwdTitle', { cwd: displayCwd })}
              onClick={() => void copyCwd()}
            >
              <Copy size={11} aria-hidden="true" />
              <span>{shortCwd}</span>
            </button>
          )}
          <Select
            className="terminal-profile-select"
            variant="compact"
            data-testid="terminal-profile-select"
            aria-label={t('s26.terminal.profileLabel')}
            value={profile}
            onChange={(e) => setProfile(e.target.value as TerminalShellProfile)}
          >
            <option value="default">{t('s26.terminal.profiles.default')}</option>
            <option value="powershell">{t('s26.terminal.profiles.powershell')}</option>
            <option value="cmd">{t('s26.terminal.profiles.cmd')}</option>
            <option value="bash">{t('s26.terminal.profiles.bash')}</option>
          </Select>
          <button
            type="button"
            className="titlebar-icon-btn"
            data-testid="terminal-run-selection-btn"
            title={t('s26.terminal.runSelection')}
            aria-label={t('s26.terminal.runSelection')}
            onClick={runSelection}
          >
            <Play size={13} />
          </button>
          <button
            type="button"
            className="titlebar-icon-btn"
            data-testid="terminal-history-btn"
            title={t('s26.terminal.history')}
            aria-label={t('s26.terminal.history')}
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((v) => !v)}
          >
            <History size={13} />
          </button>
          {historyOpen && (
            <div className="menu-popup terminal-history-popover" role="menu" aria-label={t('s26.terminal.history')} data-testid="terminal-history-popover">
              <div className="terminal-history-head">
                <span>{t('s26.terminal.history')}</span>
                {history.length > 0 && (
                  <button
                    type="button"
                    className="qv-link-btn"
                    onClick={() => {
                      setHistory([]);
                      saveTerminalHistory([]);
                    }}
                  >
                    {t('common.clearAll')}
                  </button>
                )}
              </div>
              {history.length === 0 ? (
                <div className="terminal-history-empty">{t('s26.terminal.historyEmpty')}</div>
              ) : (
                history.map((cmd) => (
                  <button
                    key={cmd}
                    type="button"
                    className="menu-item terminal-history-item"
                    role="menuitem"
                    onClick={() => replayHistory(cmd)}
                  >
                    <code>{cmd}</code>
                  </button>
                ))
              )}
            </div>
          )}
          <button type="button" className="titlebar-icon-btn" title={t('tools.newTerminal')} aria-label={t('tools.newTerminal')} data-testid="terminal-new" onClick={() => void newTerminal()}>
            <Plus size={14} />
          </button>
          {active && (
            <button type="button" className="titlebar-icon-btn" title={t('tools.killTerminal')} aria-label={t('tools.killTerminal')} onClick={() => void killTab(active.id)}>
              <Trash2 size={13} />
            </button>
          )}
          <button
            type="button"
            className="titlebar-icon-btn"
            title={minimized ? t('tools.maximize') : t('tools.minimize')}
            aria-label={minimized ? t('tools.maximize') : t('tools.minimize')}
            data-testid="terminal-minimize"
            onClick={() => setPanel(minimized ? 'open' : 'minimized')}
          >
            {minimized ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          <button type="button" className="titlebar-icon-btn" title={t('tools.closePanel')} aria-label={t('tools.closePanel')} data-testid="terminal-close" onClick={() => void closePanel()}>
            <X size={14} />
          </button>
        </div>
      </div>
      <div
        className="terminal-body"
        id="terminal-tabpanel"
        role="tabpanel"
        aria-labelledby={active ? `terminal-tab-${active.id}` : undefined}
        style={{ display: minimized ? 'none' : 'block' }}
      >
        {tabs.map((tab) => (
          <XtermView key={tab.id} tab={tab} visible={!minimized && tab.id === active?.id} onCommandSubmitted={recordCommand} />
        ))}
      </div>
    </section>
  );
}
