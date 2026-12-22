import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  Webhook,
  ArrowLeft,
  Search,
  User,
  SlidersHorizontal,
  Bell,
  Keyboard,
  Palette,
  Bird,
  Cpu,
  Boxes,
  Brain,
  MousePointerClick,
  Wifi,
  LayoutGrid,
  Bot,
  GitBranch,
  GitFork,
  Database,
  Globe,
  ShieldCheck,
  Archive,
  BarChart3,
  ShieldHalf,
} from 'lucide-react';
import { SNAP_WIDTH, useAppStore, type SettingsPageId } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { SettingsPageContent } from './SettingsPages';
import { useSettingsStore } from '../store/settingsStore';
import { revealSettingText, searchSettings } from './settingsSearch';
import { Sheet } from '../components/ui/Sheet';

interface SettingsNavItem {
  id: SettingsPageId;
  Icon: React.FC<{ size?: number }>;
  beta?: boolean;
}

interface SettingsGroup {
  groupKey: 'account' | 'management' | 'extensions' | 'coding' | 'other';
  items: SettingsNavItem[];
}

const GROUPS: SettingsGroup[] = [
  {
    groupKey: 'account',
    items: [
      { id: 'profile', Icon: User },
      { id: 'general', Icon: SlidersHorizontal },
      { id: 'appearance', Icon: Palette },
      { id: 'keyboardShortcuts', Icon: Keyboard },
      { id: 'myAttention', Icon: Bell },
      { id: 'desktopPet', Icon: Bird },
    ],
  },
  {
    groupKey: 'extensions',
    items: [
      { id: 'models', Icon: Boxes },
      { id: 'agent', Icon: Bot, beta: true },
      { id: 'extensionManagement', Icon: LayoutGrid },
      { id: 'hooks', Icon: Webhook },
      { id: 'memory', Icon: Brain },
    ],
  },
  {
    groupKey: 'management',
    items: [
      { id: 'taskRuntime', Icon: Cpu },
      { id: 'permissions', Icon: ShieldHalf },
      { id: 'computerUse', Icon: MousePointerClick },
      { id: 'builtInBrowser', Icon: Globe },
      { id: 'network', Icon: Wifi },
      { id: 'usage', Icon: BarChart3 },
    ],
  },
  {
    groupKey: 'coding',
    items: [
      { id: 'git', Icon: GitBranch },
      { id: 'worktrees', Icon: GitFork },
      { id: 'workspaceIndex', Icon: Database },
      { id: 'codeSecurity', Icon: ShieldCheck },
    ],
  },
  {
    groupKey: 'other',
    items: [{ id: 'archived', Icon: Archive }],
  },
];

export const SettingsLayout: React.FC = () => {
  const { t } = useTranslation();
  const settingsTab = useAppStore((s) => s.settingsTab);
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);
  const navigate = useAppStore((s) => s.navigate);
  const lastActiveView = useAppStore((s) => s.lastActiveView);
  const lastActiveTaskId = useAppStore((s) => s.lastActiveTaskId);
  const windowWidth = useAppStore((s) => s.windowWidth);
  const snapSettings = windowWidth < SNAP_WIDTH;
  const compactSettings = windowWidth >= SNAP_WIDTH && windowWidth < 1040;
  const [navDrawerOpen, setNavDrawerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hitIndex, setHitIndex] = useState(0);
  const saveStatus = useSettingsStore((s) => s.saveStatus);
  const saveError = useSettingsStore((s) => s.saveError);
  const flushSettings = useSettingsStore((s) => s.flush);

  const search = useMemo(
    () => searchSettings(query, (key) => t(key, { defaultValue: '' }) as string, (page) => t(`settings.pages.${page}`)),
    [query, t],
  );
  const filteredGroups = useMemo(() => {
    if (!query.trim()) return GROUPS;
    return GROUPS.map((g) => ({
      ...g,
      items: g.items.filter((item) => search.pages.has(item.id)),
    })).filter((g) => g.items.length > 0);
  }, [query, search]);

  useEffect(() => {
    setHitIndex(0);
  }, [query]);

  const backToApp = () => {
    void flushSettings();
    if (lastActiveView === 'chat' && lastActiveTaskId) {
      useSessionStore.getState().setActiveTaskId(lastActiveTaskId);
      navigate('chat', { taskId: lastActiveTaskId });
      return;
    }
    navigate(lastActiveView);
  };

  const openHit = (page: SettingsPageId, text: string) => {
    setSettingsTab(page);
    setNavDrawerOpen(false);
    // Pages load their data on mount; try a few frames before giving up.
    let tries = 0;
    const attempt = () => {
      if (revealSettingText(text) || (tries += 1) > 20) return;
      window.setTimeout(attempt, 60);
    };
    window.setTimeout(attempt, 0);
  };

  const hits = search.hits.slice(0, 12);
  const activeHit = hits.length > 0 ? hits[Math.min(hitIndex, hits.length - 1)] : null;
  const activeHitId = activeHit ? `settings-search-hit-${Math.min(hitIndex, hits.length - 1)}` : undefined;

  const navContent = (
    <>
      {!snapSettings && (
        <button type="button" className="sidebar-nav-row settings-back-btn" onClick={backToApp}>
          <ArrowLeft size={15} aria-hidden="true" />
          <span>{t('nav.backToApp')}</span>
        </button>
      )}

      <div className="settings-search-wrap">
        <Search size={13} className="settings-search-icon" aria-hidden="true" />
        <input
          className="qv-input settings-search-input"
          role="combobox"
          aria-expanded={Boolean(query.trim())}
          aria-controls="settings-search-listbox"
          aria-autocomplete="list"
          aria-activedescendant={activeHit ? activeHitId : undefined}
          placeholder={t('settings.searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query) {
              e.stopPropagation();
              setQuery('');
            } else if (e.key === 'ArrowDown' && hits.length > 0) {
              e.preventDefault();
              setHitIndex((i) => (Math.min(i, hits.length - 1) + 1) % hits.length);
            } else if (e.key === 'ArrowUp' && hits.length > 0) {
              e.preventDefault();
              setHitIndex((i) => (Math.min(i, hits.length - 1) - 1 + hits.length) % hits.length);
            } else if (e.key === 'Enter' && activeHit) {
              e.preventDefault();
              openHit(activeHit.page as SettingsPageId, activeHit.kind === 'label' ? activeHit.text : t(`settings.pages.${activeHit.page}`));
            }
          }}
          data-testid="settings-search"
          aria-label={t('s28.settings.searchLabel')}
        />
      </div>

      {query.trim() && (
        <div
          id="settings-search-listbox"
          className="settings-search-results"
          data-testid="settings-search-results"
          role="listbox"
          aria-label={t('s25.settingsSearch.results')}
        >
          {search.hits.length === 0 && search.pages.size === 0 && (
            <div className="settings-search-empty">{t('s28.settings.noResults')}</div>
          )}
          {hits.map((hit, idx) => {
            const hitId = `settings-search-hit-${idx}`;
            return (
              <button
                key={`${hit.page}:${hit.kind}:${hit.key}:${hit.text}`}
                id={hitId}
                type="button"
                role="option"
                aria-selected={idx === Math.min(hitIndex, hits.length - 1)}
                tabIndex={-1}
                className="settings-search-hit"
                data-testid="settings-search-hit"
                data-page={hit.page}
                data-kind={hit.kind}
                data-active={idx === Math.min(hitIndex, hits.length - 1) ? 'true' : undefined}
                onMouseEnter={() => setHitIndex(idx)}
                onClick={() => openHit(hit.page as SettingsPageId, hit.kind === 'label' ? hit.text : t(`settings.pages.${hit.page}`))}
              >
                <span className="settings-search-hit-text">{hit.kind === 'key' ? <code>{hit.text}</code> : hit.text}</span>
                <span className="settings-search-hit-page">{t(`settings.pages.${hit.page}`)}</span>
              </button>
            );
          })}
        </div>
      )}

      <nav className="settings-nav-groups" aria-label={t('s28.settings.navLabel')}>
        {filteredGroups.map((group) => (
          <div key={group.groupKey} className="settings-nav-group">
            <div className="s28-group-title settings-nav-group-title">{t(`settings.groups.${group.groupKey}`)}</div>
            {group.items.map(({ id, Icon, beta }) => {
              const active = settingsTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  className="sidebar-nav-row settings-nav-row"
                  data-testid={`settings-nav-${id}`}
                  data-active={active}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setSettingsTab(id);
                    setNavDrawerOpen(false);
                  }}
                >
                  <span className="settings-nav-row-label">
                    <Icon size={15} aria-hidden="true" />
                    <span className="settings-nav-row-text">{t(`settings.pages.${id}`)}</span>
                  </span>
                  {beta && <span className="qv-badge-beta">{t('common.beta')}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
    </>
  );

  return (
    <div
      className={`settings-shell${snapSettings ? ' settings-shell--snap' : ''}`}
      data-compact={compactSettings ? 'true' : undefined}
    >
      {snapSettings ? (
        <>
          <div className="settings-snap-bar">
            <button type="button" className="sidebar-nav-row settings-snap-back" onClick={backToApp}>
              <ArrowLeft size={15} aria-hidden="true" />
              <span>{t('nav.backToApp')}</span>
            </button>
            <button
              type="button"
              className="settings-mobile-nav-btn"
              data-testid="settings-mobile-nav-toggle"
              aria-expanded={navDrawerOpen}
              onClick={() => setNavDrawerOpen((v) => !v)}
            >
              <span>{t(`settings.pages.${settingsTab}`)}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          </div>
          {navDrawerOpen && (
            <Sheet
              open
              onClose={() => setNavDrawerOpen(false)}
              side="left"
              width={300}
              label={t('s28.settings.navLabel')}
              className="settings-nav-sheet"
            >
              <aside className="settings-nav-drawer" data-testid="settings-nav-drawer">
                {navContent}
              </aside>
            </Sheet>
          )}
        </>
      ) : (
        <aside className={compactSettings ? 'settings-nav-aside settings-nav-aside--compact' : 'settings-nav-aside'}>
          {navContent}
        </aside>
      )}

      <main className="main-surface settings-main">
        <div
          className="settings-save-status"
          data-testid="settings-save-status"
          data-status={saveStatus}
          role="status"
          aria-live="polite"
          title={saveStatus === 'error' ? saveError ?? undefined : undefined}
        >
          {saveStatus === 'pending' || saveStatus === 'saving'
            ? t('s25.settingsSave.saving')
            : saveStatus === 'saved'
              ? t('s25.settingsSave.saved')
              : saveStatus === 'error'
                ? t('s25.settingsSave.error', { error: saveError ?? '' })
                : ''}
        </div>
        <div className="settings-page-root">
          <SettingsPageContent page={settingsTab} />
        </div>
      </main>
    </div>
  );
};
