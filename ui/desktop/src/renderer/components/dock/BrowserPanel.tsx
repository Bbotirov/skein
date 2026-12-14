import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  Hand,
  Image as ImageIcon,
  Lock,
  MoreHorizontal,
  Plus,
  RotateCw,
  Settings,
  Trash2,
  X,
  XSquare,
} from 'lucide-react';
import { BROWSER_BLANK_URL } from '../../../shared/inAppBrowser';
import { RIGHT_DOCK_MIN_WIDTH, useAppStore } from '../../store/appStore';
import { activeBrowserTab, useBrowserStore } from '../../store/browserStore';
import { usePreviewStore } from '../../store/previewStore';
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

function hasBlockingOverlay(panelEl: HTMLElement | null): boolean {
  if (typeof document === 'undefined') return false;
  const nodes = document.querySelectorAll(OVERLAY_SELECTOR);
  for (const node of nodes) {
    if (panelEl && panelEl.contains(node)) continue;
    return true;
  }
  return false;
}

export function BrowserPanel({ floating = false }: { floating?: boolean }) {
  const { t } = useTranslation();
  const open = useBrowserStore((s) => s.open);
  const tabs = useBrowserStore((s) => s.tabs);
  const activeTabId = useBrowserStore((s) => s.activeTabId);
  const agentBusy = useBrowserStore((s) => s.agentBusy);
  const lastAction = useBrowserStore((s) => s.lastAction);
  const takeoverActive = useBrowserStore((s) => s.takeoverActive);
  const lastScreenshot = useBrowserStore((s) => s.lastScreenshot);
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
  const setActiveDockSurface = useAppStore((s) => s.setActiveDockSurface);
  const pushToast = useAppStore((s) => s.pushToast);
  const appNavigate = useAppStore((s) => s.navigate);
  const rightDockWidth = useAppStore((s) => s.rightDockWidth);
  const setRightDockWidth = useAppStore((s) => s.setRightDockWidth);
  const windowWidth = useAppStore((s) => s.windowWidth);

  const activeTab = activeBrowserTab({ tabs, activeTabId });
  const [urlInput, setUrlInput] = useState('');
  const [urlFocused, setUrlFocused] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const panelRef = useRef<HTMLElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);

  const tabUrlDisplay = activeTab && activeTab.url !== BROWSER_BLANK_URL ? activeTab.url : '';

  useEffect(() => {
    if (!urlFocused) {
      setUrlInput(tabUrlDisplay);
    }
  }, [activeTab?.id, tabUrlDisplay, urlFocused]);

  const activeTabIdOnly = activeTab?.id ?? null;
  const activeTabUrl = activeTab?.url ?? null;
  const activeTabHasError = Boolean(activeTab?.error);

  const syncBounds = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp || !open || !activeTabIdOnly || !activeTabUrl || activeTabUrl === BROWSER_BLANK_URL || activeTabHasError) {
      void window.qoder?.browser?.setBounds(null, false);
      return;
    }
    const blocked = moreOpen || hasBlockingOverlay(panelRef.current);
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
  }, [open, activeTabIdOnly, activeTabUrl, activeTabHasError, moreOpen]);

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
  }, [syncBounds, rightDockWidth, windowWidth, lastScreenshot]);

  useEffect(() => () => {
    void window.qoder?.browser?.setBounds(null, false);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onGlobalKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (moreOpen || hasBlockingOverlay(panelRef.current)) return;
      if (document.activeElement === urlInputRef.current) return;
      if (document.activeElement && panelRef.current?.contains(document.activeElement)) {
        e.preventDefault();
        void closePanel();
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [open, moreOpen, closePanel]);

  const handleSubmitUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) {
      pushToast(t('browser.errors.emptyUrl'), 'error');
      return;
    }
    const res = await navigate(trimmed, activeTab?.id);
    if (!res.ok && res.error) {
      pushToast(res.error, 'error');
      return;
    }
    urlInputRef.current?.blur();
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
  const panelWidth = floating ? undefined : Math.max(420, Math.min(620, rightDockWidth > 380 ? rightDockWidth : 460));
  const isNarrow = windowWidth < RIGHT_DOCK_MIN_WIDTH;

  return (
    <aside
      ref={panelRef}
      data-testid="browser-panel"
      data-floating={floating ? 'true' : 'false'}
      data-agent-busy={agentBusy ? 'true' : 'false'}
      data-takeover={takeoverActive ? 'true' : 'false'}
      aria-label={t('browser.title')}
      className={`pv-panel br-panel${floating ? ' pv-panel--floating' : ''}`}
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

      {/* Tab strip */}
      <div className="br-tabs-row">
        <div role="tablist" data-testid="browser-tabs" className="pv-tabs br-tabs">
          {tabs.map((tab) => {
            const selected = tab.id === activeTab?.id;
            const titleText = tab.title || (tab.url === BROWSER_BLANK_URL ? t('browser.newTab') : tab.url);
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                data-testid="browser-tab"
                data-tab-id={tab.id}
                data-active={selected ? 'true' : 'false'}
                title={tab.url === BROWSER_BLANK_URL ? t('browser.newTab') : `${titleText}\n${tab.url}`}
                className="pv-tab br-tab"
                onClick={() => void switchTab(tab.id)}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                  const i = tabs.indexOf(tab);
                  const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
                  void switchTab(next.id);
                  e.preventDefault();
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) void closeTab(tab.id);
                }}
              >
                {tab.loading ? (
                  <span className="br-tab-spinner" aria-hidden />
                ) : (
                  <Globe size={13} className="br-tab-icon" />
                )}
                <span className="pv-tab-name">{titleText}</span>
                <button
                  type="button"
                  aria-label={t('browser.closeTab')}
                  title={t('browser.closeTab')}
                  data-testid="browser-tab-close"
                  className="pv-tab-close"
                  onClick={(e) => {
                    e.stopPropagation();
                    void closeTab(tab.id);
                  }}
                >
                  <X size={12} />
                </button>
              </div>
            );
          })}
          <ToolButton
            icon={Plus}
            label={t('browser.newTab')}
            testId="browser-new-tab"
            onClick={() => void newTab()}
            size={14}
          />
        </div>
        <div className="br-tabs-actions">
          {previewOpen && (
            <ToolButton
              icon={Eye}
              label={t('browser.switchToPreview')}
              testId="browser-switch-preview"
              onClick={() => setActiveDockSurface('preview')}
              size={14}
            />
          )}
          <ToolButton
            icon={X}
            label={t('browser.close')}
            shortcut="Esc"
            testId="browser-close"
            onClick={() => void closePanel()}
            size={15}
          />
        </div>
      </div>

      {/* Navigation & Address bar */}
      <div className="br-nav-bar" role="toolbar" aria-label={t('browser.toolbarLabel')}>
        <ToolButton
          icon={ArrowLeft}
          label={t('browser.back')}
          shortcut="Alt+Left"
          testId="browser-back"
          disabled={!activeTab?.canGoBack}
          onClick={() => activeTab && void back(activeTab.id)}
        />
        <ToolButton
          icon={ArrowRight}
          label={t('browser.forward')}
          shortcut="Alt+Right"
          testId="browser-forward"
          disabled={!activeTab?.canGoForward}
          onClick={() => activeTab && void forward(activeTab.id)}
        />
        <ToolButton
          icon={RotateCw}
          label={t('browser.reload')}
          shortcut="Ctrl+R"
          testId="browser-reload"
          disabled={isBlank || !activeTab}
          onClick={() => activeTab && void reload(activeTab.id)}
        />

        <form className="br-url-form" onSubmit={(e) => void handleSubmitUrl(e)}>
          <span className="br-url-lock" aria-hidden title={isHttps ? 'HTTPS' : 'HTTP'}>
            {isHttps ? <Lock size={12} /> : <Globe size={12} />}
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
        </form>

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

        <button
          ref={moreRef}
          type="button"
          className="pv-btn"
          data-testid="browser-overflow"
          title={t('fileMenu.more')}
          aria-label={t('fileMenu.more')}
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((v) => !v)}
        >
          <MoreHorizontal size={15} strokeWidth={1.75} />
        </button>
      </div>

      {/* Loading bar */}
      <div className="br-progress-track" aria-hidden={!activeTab?.loading}>
        {activeTab?.loading && <div className="br-progress-bar" data-testid="browser-loading-bar" />}
      </div>

      {/* Recent screenshot artifact pill */}
      {lastScreenshot && (
        <div className="br-shot-banner" data-testid="browser-screenshot-banner">
          <ImageIcon size={13} style={{ color: 'var(--accent)', flexShrink: 0 }} />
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
            className="pv-tab-close"
            style={{ opacity: 1 }}
            aria-label={t('common.close')}
            onClick={() => setLastScreenshot(null)}
          >
            <X size={12} />
          </button>
        </div>
      )}

      {/* Native WebContentsView target area / Empty & Error fallbacks */}
      <div ref={viewportRef} className="br-viewport" data-testid="browser-viewport">
        {isBlank ? (
          <div className="br-overlay-state" data-testid="browser-empty">
            <EmptyState
              icon={<Globe size={28} />}
              title={t('browser.emptyTitle')}
              description={t('browser.emptyDesc')}
              action={
                <button
                  type="button"
                  className="qv-btn qv-btn--primary"
                  data-testid="browser-focus-url"
                  onClick={() => {
                    urlInputRef.current?.focus();
                    urlInputRef.current?.select();
                  }}
                >
                  {t('browser.enterUrl')}
                </button>
              }
            />
          </div>
        ) : activeTab?.error ? (
          <div className="br-overlay-state" data-testid="browser-error">
            <EmptyState
              icon={<AlertCircle size={28} style={{ color: 'var(--danger-soft)' }} />}
              title={t('browser.errorTitle')}
              description={activeTab.error}
              action={
                <button
                  type="button"
                  className="qv-btn qv-btn--primary"
                  data-testid="browser-retry"
                  onClick={() => void reload(activeTab.id)}
                >
                  <RotateCw size={13} />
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
