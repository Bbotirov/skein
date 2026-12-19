import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FolderOpen,
  Globe,
  Hand,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PanelRight,
  Plus,
  RotateCw,
  Search,
  Settings,
  Trash2,
  X,
  XSquare,
} from 'lucide-react';
import { BROWSER_BLANK_URL, validateBrowserUrl } from '../../../shared/inAppBrowser';
import { RIGHT_DOCK_MIN_WIDTH, useAppStore } from '../../store/appStore';
import { activeBrowserTab, useBrowserStore } from '../../store/browserStore';
import { usePreviewStore } from '../../store/previewStore';
import { useLightboxStore } from '../../store/lightboxStore';
import { confirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';
import { OverflowMenu, ToolButton, type OverflowItem } from './PreviewPanel';

const OVERLAY_SELECTOR = [
  '[role="dialog"][aria-modal="true"]',
  '[role="menu"]',
  '.tools-popover',
  '.radial-quick-menu',
  '.modal-backdrop',
  '.file-menu',
].join(',');

const QUICK_LOCAL_URLS = [
  'http://localhost:3000',
  'http://localhost:5173',
  'http://localhost:8080',
];

function hasBlockingOverlay(panelEl: HTMLElement | null): boolean {
  if (typeof document === 'undefined') return false;
  const nodes = document.querySelectorAll(OVERLAY_SELECTOR);
  for (const node of nodes) {
    if (panelEl && panelEl.contains(node)) continue;
    return true;
  }
  return false;
}

function PageReferenceIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect
        x="3"
        y="3"
        width="12"
        height="12"
        rx="2.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray="2.6 2.2"
      />
      <circle cx="9" cy="9" r="1.4" fill="currentColor" />
    </svg>
  );
}

function TerminalSurfaceIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect x="2.5" y="3.5" width="13" height="11" rx="2.2" stroke="currentColor" strokeWidth="1.5" />
      <line x1="2.5" y1="11" x2="15.5" y2="11" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function NewTabIllustration() {
  return (
    <svg
      className="br-newtab-art"
      width="160"
      height="112"
      viewBox="0 0 160 112"
      fill="none"
      aria-hidden="true"
    >
      {/* Browser window frame */}
      <rect x="20" y="12" width="104" height="76" rx="8" stroke="currentColor" strokeWidth="1.5" opacity="0.55" />
      <line x1="20" y1="27" x2="124" y2="27" stroke="currentColor" strokeWidth="1.2" opacity="0.4" />
      <circle cx="30" cy="19.5" r="2" fill="currentColor" opacity="0.5" />
      <circle cx="37" cy="19.5" r="2" fill="currentColor" opacity="0.5" />
      <circle cx="44" cy="19.5" r="2" fill="currentColor" opacity="0.5" />
      {/* Qoduck / explorer line-art silhouette */}
      <path
        d="M52 78 C52 62, 62 52, 74 52 C86 52, 95 62, 95 78"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.72"
      />
      <circle cx="72" cy="45" r="10.5" stroke="currentColor" strokeWidth="1.6" opacity="0.75" />
      {/* Beak */}
      <path
        d="M78 44 L86 46 L78 48.5"
        stroke="var(--accent)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Eye */}
      <circle cx="70" cy="43.5" r="1.4" fill="currentColor" opacity="0.85" />
      {/* Tuft */}
      <path d="M70 34.5 C69 30.5, 73 29.5, 74 34" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.65" />
      {/* Paper plane & dotted flight path */}
      <path
        d="M84 41 C93 34, 102 42, 111 33"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeDasharray="2.5 2.5"
        opacity="0.5"
      />
      <path
        d="M113 30 L132 24 L122 39 L119 33 Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
        opacity="0.7"
      />
      {/* Ground accents */}
      <path d="M16 88 H138" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" opacity="0.28" />
    </svg>
  );
}

export function BrowserPanel({ floating = false }: { floating?: boolean }) {
  const { t } = useTranslation();
  const open = useBrowserStore((s) => s.open);
  const tabs = useBrowserStore((s) => s.tabs);
  const activeTabId = useBrowserStore((s) => s.activeTabId);
  const agentBusy = useBrowserStore((s) => s.agentBusy);
  const lastAction = useBrowserStore((s) => s.lastAction);
  const takeoverActive = useBrowserStore((s) => s.takeoverActive);
  const allowDownloads = useBrowserStore((s) => s.allowDownloads);
  const lastScreenshot = useBrowserStore((s) => s.lastScreenshot);
  const history = useBrowserStore((s) => s.history);
  const downloads = useBrowserStore((s) => s.downloads);
  const expanded = useBrowserStore((s) => s.expanded);
  const toggleExpanded = useBrowserStore((s) => s.toggleExpanded);
  const navigate = useBrowserStore((s) => s.navigate);
  const back = useBrowserStore((s) => s.back);
  const forward = useBrowserStore((s) => s.forward);
  const reload = useBrowserStore((s) => s.reload);
  const newTab = useBrowserStore((s) => s.newTab);
  const switchTab = useBrowserStore((s) => s.switchTab);
  const closeTab = useBrowserStore((s) => s.closeTab);
  const closeOtherTabs = useBrowserStore((s) => s.closeOtherTabs);
  const closePanel = useBrowserStore((s) => s.closePanel);
  const clearData = useBrowserStore((s) => s.clearData);
  const setLastScreenshot = useBrowserStore((s) => s.setLastScreenshot);

  const previewOpen = usePreviewStore((s) => s.open);
  const lightboxOpen = useLightboxStore((s) => s.open);
  const terminalPanel = useAppStore((s) => s.terminalPanel);
  const toggleTerminalPanel = useAppStore((s) => s.toggleTerminalPanel);
  const setActiveDockSurface = useAppStore((s) => s.setActiveDockSurface);
  const pushToast = useAppStore((s) => s.pushToast);
  const appNavigate = useAppStore((s) => s.navigate);
  const rightDockWidth = useAppStore((s) => s.rightDockWidth);
  const setRightDockWidth = useAppStore((s) => s.setRightDockWidth);
  const windowWidth = useAppStore((s) => s.windowWidth);
  const narrowSidebarDrawerOpen = useAppStore((s) => s.narrowSidebarDrawerOpen);

  const activeTab = activeBrowserTab({ tabs, activeTabId });
  const [urlInput, setUrlInput] = useState('');
  const [urlFocused, setUrlFocused] = useState(false);
  const [newTabQuery, setNewTabQuery] = useState('');
  const [newTabSearchFocused, setNewTabSearchFocused] = useState(false);
  const [quickLinksOpen, setQuickLinksOpen] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const panelRef = useRef<HTMLElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const newTabSearchRef = useRef<HTMLInputElement>(null);
  const downloadsWrapRef = useRef<HTMLDivElement>(null);
  const quickLinksWrapRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);

  const tabUrlDisplay = activeTab && activeTab.url !== BROWSER_BLANK_URL ? activeTab.url : '';

  useEffect(() => {
    if (!urlFocused) {
      setUrlInput(tabUrlDisplay);
    }
  }, [activeTab?.id, tabUrlDisplay, urlFocused]);

  useEffect(() => {
    setNewTabQuery('');
    setQuickLinksOpen(false);
  }, [activeTab?.id, activeTab?.url]);

  const activeTabIdOnly = activeTab?.id ?? null;
  const activeTabUrl = activeTab?.url ?? null;
  const activeTabHasError = Boolean(activeTab?.error);

  const syncBounds = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp || !open || !activeTabIdOnly || !activeTabUrl || activeTabUrl === BROWSER_BLANK_URL || activeTabHasError) {
      void window.qoder?.browser?.setBounds(null, false);
      return;
    }
    const blocked = moreOpen || downloadsOpen || lightboxOpen || narrowSidebarDrawerOpen || hasBlockingOverlay(panelRef.current);
    if (blocked) {
      void window.qoder?.browser?.setBounds(null, false);
      return;
    }
    const r = vp.getBoundingClientRect();
    if (r.width < 20 || r.height < 20) {
      void window.qoder?.browser?.setBounds(null, false);
      return;
    }
    void window.qoder?.browser?.setBounds(
      { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
      true,
    );
  }, [open, activeTabIdOnly, activeTabUrl, activeTabHasError, moreOpen, downloadsOpen, lightboxOpen, narrowSidebarDrawerOpen]);

  useEffect(() => {
    syncBounds();
    const vp = viewportRef.current;
    const ro = vp ? new ResizeObserver(() => syncBounds()) : null;
    if (vp && ro) ro.observe(vp);
    const mo = new MutationObserver(() => syncBounds());
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['role', 'aria-modal', 'class'] });
    const onWinResize = () => syncBounds();
    window.addEventListener('resize', onWinResize);
    return () => {
      ro?.disconnect();
      mo.disconnect();
      window.removeEventListener('resize', onWinResize);
    };
  }, [syncBounds, rightDockWidth, windowWidth, lastScreenshot, expanded]);

  useEffect(() => () => {
    void window.qoder?.browser?.setBounds(null, false);
  }, []);

  useEffect(() => {
    if (!downloadsOpen && !quickLinksOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (downloadsOpen && downloadsWrapRef.current && !downloadsWrapRef.current.contains(target)) {
        setDownloadsOpen(false);
      }
      if (quickLinksOpen && quickLinksWrapRef.current && !quickLinksWrapRef.current.contains(target)) {
        setQuickLinksOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setDownloadsOpen(false);
        setQuickLinksOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [downloadsOpen, quickLinksOpen]);

  useEffect(() => {
    if (!open) return undefined;
    const onGlobalKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (moreOpen || downloadsOpen || quickLinksOpen || hasBlockingOverlay(panelRef.current)) return;
      if (document.activeElement === urlInputRef.current) return;
      if (document.activeElement && panelRef.current?.contains(document.activeElement)) {
        e.preventDefault();
        void closePanel();
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [open, moreOpen, downloadsOpen, quickLinksOpen, closePanel]);

  const navigateWithToast = async (rawTarget: string) => {
    const res = await navigate(rawTarget, activeTab?.id);
    if (!res.ok && res.error) {
      pushToast(res.error, 'error');
      return false;
    }
    return true;
  };

  const handleSubmitUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) {
      pushToast(t('browser.errors.emptyUrl'), 'error');
      return;
    }
    if (await navigateWithToast(trimmed)) {
      urlInputRef.current?.blur();
    }
  };

  const handleUrlKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setUrlInput(tabUrlDisplay);
      setUrlFocused(false);
      urlInputRef.current?.blur();
    }
  };

  const trimmedNewTabQuery = newTabQuery.trim();
  const filteredHistory = useMemo(() => {
    const q = trimmedNewTabQuery.toLowerCase();
    if (!q) return history.slice(0, 5);
    return history
      .filter((h) => h.title.toLowerCase().includes(q) || h.url.toLowerCase().includes(q))
      .slice(0, 6);
  }, [history, trimmedNewTabQuery]);

  const newTabUrlCheck = useMemo(
    () => (trimmedNewTabQuery ? validateBrowserUrl(trimmedNewTabQuery, { normalizeAddressBar: true }) : null),
    [trimmedNewTabQuery],
  );

  const handleNewTabSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = trimmedNewTabQuery;
    if (!q) {
      urlInputRef.current?.focus();
      urlInputRef.current?.select();
      return;
    }
    const checked = validateBrowserUrl(q, { normalizeAddressBar: true });
    if (checked.ok || checked.code === 'file-forbidden' || checked.code === 'scheme-forbidden' || checked.code === 'external-scheme') {
      await navigateWithToast(q);
      return;
    }
    if (filteredHistory.length > 0) {
      await navigateWithToast(filteredHistory[0].url);
      return;
    }
    await navigateWithToast(`https://duckduckgo.com/?q=${encodeURIComponent(q)}`);
  };

  const handlePageReference = () => {
    if (!activeTab || activeTab.url === BROWSER_BLANK_URL) return;
    const title = (activeTab.title || activeTab.url).trim();
    const snippet = `[${title}](${activeTab.url})`;
    window.dispatchEvent(new CustomEvent('skein:composer-insert', { detail: { text: snippet, focus: true } }));
    pushToast(t('browser.toast.pageReferenced'), 'success');
  };

  const startDockResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = Math.max(360, rightDockWidth);
    const onMove = (ev: PointerEvent) => setRightDockWidth(startW + (startX - ev.clientX));
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const canOpenExternal = Boolean(activeTab && /^https?:\/\//i.test(activeTab.url));
  const overflowItems: OverflowItem[] = [
    {
      id: 'open-external',
      icon: ExternalLink,
      label: t('browser.menu.openExternal'),
      run: () => {
        if (activeTab) void window.qoder.app.openExternal(activeTab.url, { forceExternal: true });
      },
      ...(canOpenExternal ? {} : { disabledReason: t('browser.menu.noPage') }),
    },
    {
      id: 'copy-url',
      icon: Copy,
      label: t('browser.menu.copyUrl'),
      run: () => {
        if (!activeTab) return;
        void navigator.clipboard.writeText(activeTab.url);
        pushToast(t('browser.toast.urlCopied'), 'success');
      },
      ...(canOpenExternal ? {} : { disabledReason: t('browser.menu.noPage') }),
    },
    {
      id: 'clear-data',
      icon: Trash2,
      label: t('browser.menu.clearData'),
      separatorBefore: true,
      run: () => {
        void (async () => {
          const confirmed = await confirmDialog({
            title: t('browser.settings.clearData'),
            body: t('browser.settings.clearDataConfirm'),
            confirmLabel: t('browser.settings.clearDataAction'),
            danger: true,
          });
          if (!confirmed) return;
          await clearData();
          pushToast(t('browser.toast.dataCleared'), 'success');
        })();
      },
    },
    {
      id: 'close-others',
      icon: XSquare,
      label: t('preview.tools.closeOthers'),
      run: () => {
        if (activeTab) void closeOtherTabs(activeTab.id);
      },
      ...(tabs.length > 1 ? {} : { disabledReason: t('preview.tools.onlyTab') }),
    },
    {
      id: 'settings',
      icon: Settings,
      label: t('browser.menu.settings'),
      separatorBefore: true,
      run: () => {
        void closePanel();
        appNavigate('settings', { settingsTab: 'builtInBrowser' });
      },
    },
  ];

  const isBlank = !activeTab || activeTab.url === BROWSER_BLANK_URL;
  const isHttps = Boolean(activeTab && /^https:\/\//i.test(activeTab.url));
  const webviewActive = !isBlank && !activeTab?.error;
  const basePanelWidth = Math.max(420, Math.min(620, rightDockWidth > 380 ? rightDockWidth : 460));
  const expandedPanelWidth = Math.max(580, Math.min(780, Math.round(windowWidth * 0.48)));
  const panelWidth = floating ? undefined : expanded ? expandedPanelWidth : basePanelWidth;
  const isNarrow = windowWidth < RIGHT_DOCK_MIN_WIDTH;
  const showResultsDropdown =
    isBlank && newTabSearchFocused && (filteredHistory.length > 0 || (trimmedNewTabQuery.length > 0 && !newTabUrlCheck?.ok));

  return (
    <aside
      ref={panelRef}
      data-testid="browser-panel"
      data-floating={floating ? 'true' : 'false'}
      data-expanded={expanded ? 'true' : 'false'}
      data-webview-active={webviewActive ? 'true' : 'false'}
      data-agent-busy={agentBusy ? 'true' : 'false'}
      data-takeover={takeoverActive ? 'true' : 'false'}
      aria-label={t('browser.title')}
      className={`pv-panel br-panel${floating ? ' pv-panel--floating' : ''}${floating && expanded ? ' br-panel--floating-expanded' : ''}`}
      style={panelWidth ? { width: panelWidth, position: 'relative' } : undefined}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && (e.key === 'l' || e.key === 'L')) {
          e.preventDefault();
          e.stopPropagation();
          urlInputRef.current?.focus();
          urlInputRef.current?.select();
        } else if (e.altKey && e.key === 'ArrowLeft' && activeTab?.canGoBack) {
          e.preventDefault();
          void back(activeTab.id);
        } else if (e.altKey && e.key === 'ArrowRight' && activeTab?.canGoForward) {
          e.preventDefault();
          void forward(activeTab.id);
        } else if ((e.ctrlKey || e.metaKey) && (e.key === 'r' || e.key === 'R') && !isBlank && activeTab) {
          e.preventDefault();
          e.stopPropagation();
          void reload(activeTab.id);
        }
      }}
    >
      {!floating && !isNarrow && (
        <div
          className="qv-dock-resizer"
          data-testid="browser-dock-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label={t('s26.dock.resizeLabel')}
          onPointerDown={startDockResize}
        />
      )}

      {/* Row 1: Qoder panel header — [Globe] Browser chip + 4 ghost controls (+, expand, terminal surface, panel toggle) */}
      <div className="br-header-row">
        <div className="br-header-left">
          <div className="br-surface-chip" data-testid="browser-surface-chip">
            <Globe size={15} strokeWidth={1.75} className="br-surface-chip-icon" />
            <span>{t('browser.surfaceLabel')}</span>
          </div>
          {previewOpen && (
            <ToolButton
              icon={Eye}
              label={t('browser.switchToPreview')}
              testId="browser-switch-preview"
              onClick={() => setActiveDockSurface('preview')}
              size={14}
            />
          )}
        </div>
        <div className="br-header-actions">
          <ToolButton
            icon={Plus}
            label={t('browser.newTab')}
            testId="browser-new-tab"
            onClick={() => void newTab()}
            size={16}
          />
          <ToolButton
            icon={expanded ? Minimize2 : Maximize2}
            label={expanded ? t('browser.restoreWidth') : t('browser.expand')}
            testId="browser-expand"
            pressed={expanded}
            onClick={toggleExpanded}
            size={15}
          />
          <button
            type="button"
            className="pv-btn br-ghost-btn"
            data-testid="browser-toggle-terminal"
            title={`${t('browser.toggleTerminal')} (Ctrl+Shift+J)`}
            aria-label={t('browser.toggleTerminal')}
            aria-pressed={terminalPanel === 'open'}
            onClick={toggleTerminalPanel}
          >
            <TerminalSurfaceIcon size={15} />
          </button>
          <button
            type="button"
            className="pv-btn br-panel-toggle-btn"
            data-testid="browser-close"
            title={`${t('browser.close')} (Esc)`}
            aria-label={t('browser.close')}
            aria-pressed={open}
            aria-keyshortcuts="Esc"
            onClick={() => void closePanel()}
          >
            <PanelRight size={15} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Row 2: Navigation & Address bar */}
      <div className="br-nav-bar" role="toolbar" aria-label={t('browser.toolbarLabel')}>
        <div className="br-nav-arrows">
          <ToolButton
            icon={ChevronLeft}
            label={t('browser.back')}
            shortcut="Alt+Left"
            testId="browser-back"
            disabled={!activeTab?.canGoBack}
            onClick={() => activeTab && void back(activeTab.id)}
            size={16}
          />
          <ToolButton
            icon={ChevronRight}
            label={t('browser.forward')}
            shortcut="Alt+Right"
            testId="browser-forward"
            disabled={!activeTab?.canGoForward}
            onClick={() => activeTab && void forward(activeTab.id)}
            size={16}
          />
          <ToolButton
            icon={RotateCw}
            label={t('browser.reload')}
            shortcut="Ctrl+R"
            testId="browser-reload"
            disabled={isBlank || !activeTab}
            onClick={() => activeTab && void reload(activeTab.id)}
            size={15}
          />
        </div>

        <form className="br-url-form" onSubmit={(e) => void handleSubmitUrl(e)}>
          <span
            className="br-url-lock"
            aria-hidden
            title={isBlank ? t('browser.addressBar') : isHttps ? 'HTTPS' : 'HTTP'}
          >
            <Globe size={15} strokeWidth={1.65} />
          </span>
          <input
            ref={urlInputRef}
            type="text"
            className="br-url-input"
            data-testid="browser-url-input"
            aria-label={t('browser.addressBar')}
            placeholder={t('browser.addressPlaceholder')}
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            onFocus={(e) => {
              setUrlFocused(true);
              e.currentTarget.select();
            }}
            onBlur={() => setUrlFocused(false)}
            onKeyDown={handleUrlKeyDown}
          />
          {agentBusy && (
            <span
              className="br-status-pill br-status-pill--agent"
              data-testid="browser-agent-badge"
              title={lastAction ? `${lastAction.tool}: ${lastAction.summary}` : t('browser.agentActing')}
            >
              <span className="br-status-dot" aria-hidden />
              <span>{t('browser.agentActing')}</span>
            </span>
          )}
          {!agentBusy && takeoverActive && (
            <span
              className="br-status-pill br-status-pill--takeover"
              data-testid="browser-takeover-badge"
              title={t('browser.takeoverHint')}
            >
              <Hand size={11} />
              <span>{t('browser.takeover')}</span>
            </span>
          )}
        </form>

        <div className="br-nav-right">
          <button
            type="button"
            className="pv-btn br-ghost-btn"
            data-testid="browser-page-ref"
            title={t('browser.pageRangeTooltip')}
            aria-label={t('browser.pageRange')}
            disabled={isBlank}
            onClick={handlePageReference}
          >
            <PageReferenceIcon size={16} />
          </button>

          <div className="br-popover-anchor" ref={downloadsWrapRef}>
            <button
              type="button"
              className="pv-btn br-ghost-btn"
              data-testid="browser-downloads"
              title={t('browser.downloads')}
              aria-label={t('browser.downloads')}
              aria-haspopup="menu"
              aria-expanded={downloadsOpen}
              onClick={() => {
                setMoreOpen(false);
                setDownloadsOpen((v) => !v);
              }}
            >
              <Download size={15} strokeWidth={1.75} />
              {downloads.length > 0 && <span className="br-downloads-dot" aria-hidden />}
            </button>
            {downloadsOpen && (
              <div className="br-popover" role="menu" aria-label={t('browser.downloads')} data-testid="browser-downloads-popover">
                <div className="br-popover-head">
                  <span>{t('browser.downloads')}</span>
                  <button
                    type="button"
                    className="br-popover-link"
                    onClick={() => {
                      setDownloadsOpen(false);
                      void closePanel();
                      appNavigate('settings', { settingsTab: 'builtInBrowser' });
                    }}
                  >
                    {t('browser.openBrowserSettings')}
                  </button>
                </div>
                <div className="br-popover-policy">
                  {allowDownloads ? t('browser.downloadsPolicyAllowed') : t('browser.downloadsPolicyBlocked')}
                </div>
                {downloads.length === 0 ? (
                  <div className="br-popover-empty">{t('browser.downloadsEmpty')}</div>
                ) : (
                  <div className="br-popover-list">
                    {downloads.map((dl) => (
                      <div key={dl.id} className="br-download-item">
                        <div className="br-download-meta">
                          <span className="br-download-name" title={dl.url}>
                            {dl.filename}
                          </span>
                          <span className={`br-download-badge br-download-badge--${dl.status}`}>
                            {dl.status === 'saved'
                              ? t('browser.downloadSavedBadge')
                              : t('browser.downloadBlockedBadge')}
                          </span>
                        </div>
                        {dl.status === 'saved' && dl.path && (
                          <button
                            type="button"
                            className="br-popover-link"
                            onClick={() => {
                              const idx = Math.max(dl.path!.lastIndexOf('\\'), dl.path!.lastIndexOf('/'));
                              const dir = idx > 0 ? dl.path!.slice(0, idx) : '.';
                              const file = idx > 0 ? dl.path!.slice(idx + 1) : dl.path!;
                              void window.qoder.files.reveal(dir, file);
                            }}
                          >
                            {t('browser.revealDownload')}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            ref={moreRef}
            type="button"
            className="pv-btn br-ghost-btn"
            data-testid="browser-overflow"
            title={t('fileMenu.more')}
            aria-label={t('fileMenu.more')}
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            onClick={() => {
              setDownloadsOpen(false);
              setMoreOpen((v) => !v);
            }}
          >
            <MoreHorizontal size={15} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Row 3: Tab strip */}
      <div className="br-tabs-row">
        <div role="tablist" aria-label={t('browser.title')} data-testid="browser-tabs" className="pv-tabs br-tabs">
          {tabs.map((tab) => {
            const selected = tab.id === activeTab?.id;
            const isTabBlank = tab.url === BROWSER_BLANK_URL;
            const titleText = isTabBlank ? t('browser.newTab') : tab.title || tab.url;
            return (
              <div
                key={tab.id}
                role="tab"
                id={`browser-tab-${tab.id}`}
                aria-controls="browser-tabpanel"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                data-testid="browser-tab"
                data-tab-id={tab.id}
                data-active={selected ? 'true' : 'false'}
                title={isTabBlank ? t('browser.newTab') : `${titleText}\n${tab.url}`}
                className="pv-tab br-tab"
                onClick={() => void switchTab(tab.id)}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
                  const i = tabs.indexOf(tab);
                  const targetIndex =
                    e.key === 'Home'
                      ? 0
                      : e.key === 'End'
                        ? tabs.length - 1
                        : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
                  void switchTab(tabs[targetIndex].id);
                  e.preventDefault();
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) void closeTab(tab.id);
                }}
              >
                {tab.loading ? (
                  <span className="br-tab-spinner" aria-hidden />
                ) : (
                  <Globe size={14} strokeWidth={1.65} className="br-tab-icon" />
                )}
                <span className="pv-tab-name">{titleText}</span>
                <button
                  type="button"
                  aria-label={t('browser.closeTab')}
                  title={t('browser.closeTab')}
                  data-testid="browser-tab-close"
                  className="pv-tab-close br-tab-close"
                  onClick={(e) => {
                    e.stopPropagation();
                    void closeTab(tab.id);
                  }}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Loading bar */}
      <div className="br-progress-track" aria-hidden={!activeTab?.loading}>
        {activeTab?.loading && <div className="br-progress-bar" data-testid="browser-loading-bar" />}
      </div>

      {/* Recent screenshot artifact pill */}
      {lastScreenshot && (
        <div className="br-shot-banner" data-testid="browser-screenshot-banner">
          <ImageIcon size={13} className="br-shot-icon" />
          <span className="br-shot-name" title={lastScreenshot.path}>
            {lastScreenshot.name}
          </span>
          <button
            type="button"
            className="br-shot-open"
            data-testid="browser-screenshot-open"
            onClick={() => void usePreviewStore.getState().openPreview(lastScreenshot.path)}
          >
            {t('browser.openInPreview')}
          </button>
          <button
            type="button"
            className="pv-tab-close br-shot-close"
            aria-label={t('common.close')}
            onClick={() => setLastScreenshot(null)}
          >
            <X size={12} />
          </button>
        </div>
      )}

      {/* Native WebContentsView target area / New Tab Empty & Error fallbacks */}
      <div
        ref={viewportRef}
        className="br-viewport"
        data-testid="browser-viewport"
        id="browser-tabpanel"
        role="tabpanel"
        aria-labelledby={activeTab ? `browser-tab-${activeTab.id}` : undefined}
      >
        {isBlank ? (
          <div className="br-overlay-state br-newtab" data-testid="browser-empty">
            <div className="br-newtab-inner">
              <NewTabIllustration />

              <div className="br-newtab-search-wrap">
                <form
                  role="search"
                  className="br-newtab-search-form"
                  data-testid="browser-newtab-search-form"
                  onSubmit={(e) => void handleNewTabSearchSubmit(e)}
                >
                  <Search size={15} strokeWidth={1.75} className="br-newtab-search-icon" aria-hidden="true" />
                  <input
                    ref={newTabSearchRef}
                    type="search"
                    className="br-newtab-search-input"
                    data-testid="browser-newtab-search"
                    aria-label={t('browser.newTabSearchLabel')}
                    placeholder={t('browser.newTabSearchPlaceholder')}
                    value={newTabQuery}
                    onChange={(e) => setNewTabQuery(e.target.value)}
                    onFocus={() => setNewTabSearchFocused(true)}
                    onBlur={() => setTimeout(() => setNewTabSearchFocused(false), 150)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        setNewTabQuery('');
                        setNewTabSearchFocused(false);
                        newTabSearchRef.current?.blur();
                      }
                    }}
                  />
                </form>

                {showResultsDropdown && (
                  <div className="br-newtab-results" data-testid="browser-newtab-results" role="listbox">
                    {filteredHistory.map((item) => (
                      <button
                        key={item.url}
                        type="button"
                        role="option"
                        aria-selected={false}
                        className="br-newtab-result-item"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => void navigateWithToast(item.url)}
                      >
                        <Globe size={13} className="br-newtab-result-icon" />
                        <span className="br-newtab-result-title">{item.title}</span>
                        <span className="br-newtab-result-url">{item.url}</span>
                      </button>
                    ))}
                    {trimmedNewTabQuery && !newTabUrlCheck?.ok && (
                      <button
                        type="button"
                        role="option"
                        aria-selected={false}
                        className="br-newtab-result-item"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() =>
                          void navigateWithToast(`https://duckduckgo.com/?q=${encodeURIComponent(trimmedNewTabQuery)}`)
                        }
                      >
                        <Search size={13} className="br-newtab-result-icon" />
                        <span className="br-newtab-result-title">
                          {t('browser.searchWeb', { query: trimmedNewTabQuery })}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="br-newtab-tile-wrap" ref={quickLinksWrapRef}>
                <button
                  type="button"
                  className="br-newtab-globe-tile"
                  data-testid="browser-newtab-globe-tile"
                  title={t('browser.quickLinksTitle')}
                  aria-label={t('browser.quickLinksTitle')}
                  aria-expanded={quickLinksOpen}
                  onClick={() => setQuickLinksOpen((v) => !v)}
                >
                  <Globe size={20} strokeWidth={1.6} />
                </button>

                {quickLinksOpen && (
                  <div className="br-quicklinks-popover" data-testid="browser-newtab-quicklinks" role="menu">
                    <div className="br-popover-head">
                      <span>{t('browser.quickLinksTitle')}</span>
                    </div>
                    {QUICK_LOCAL_URLS.map((addr) => (
                      <button
                        key={addr}
                        type="button"
                        role="menuitem"
                        className="br-newtab-result-item"
                        onClick={() => {
                          setQuickLinksOpen(false);
                          void navigateWithToast(addr);
                        }}
                      >
                        <Globe size={13} className="br-newtab-result-icon" />
                        <span className="br-newtab-result-title">{addr}</span>
                      </button>
                    ))}
                    {history.slice(0, 3).map((h) => (
                      <button
                        key={h.url}
                        type="button"
                        role="menuitem"
                        className="br-newtab-result-item"
                        onClick={() => {
                          setQuickLinksOpen(false);
                          void navigateWithToast(h.url);
                        }}
                      >
                        <ExternalLink size={13} className="br-newtab-result-icon" />
                        <span className="br-newtab-result-title">{h.title}</span>
                      </button>
                    ))}
                    <div className="menu-separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="br-newtab-result-item"
                      data-testid="browser-focus-url"
                      onClick={() => {
                        setQuickLinksOpen(false);
                        urlInputRef.current?.focus();
                        urlInputRef.current?.select();
                      }}
                    >
                      <FolderOpen size={13} className="br-newtab-result-icon" />
                      <span className="br-newtab-result-title">{t('browser.focusAddressBar')}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : activeTab?.error ? (
          <div className="br-overlay-state" data-testid="browser-error">
            <EmptyState
              icon={<AlertCircle size={28} className="br-error-icon" />}
              title={t('browser.errorTitle')}
              description={activeTab.error || t('browser.pageUnavailable')}
              action={
                <button
                  type="button"
                  className="qv-btn qv-btn--primary"
                  data-testid="browser-retry"
                  onClick={() => void reload(activeTab.id)}
                >
                  <RotateCw size={13} aria-hidden="true" />
                  <span>{t('browser.reload')}</span>
                </button>
              }
            />
          </div>
        ) : null}
      </div>

      {moreOpen && (
        <OverflowMenu
          items={overflowItems}
          anchor={moreRef.current}
          testId="browser-overflow-menu"
          itemTestIdPrefix="browser-more"
          onClose={(refocus) => {
            setMoreOpen(false);
            if (refocus) moreRef.current?.focus();
          }}
        />
      )}
    </aside>
  );
}
