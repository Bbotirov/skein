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
import { useAppStore, type SettingsPageId } from '../store/appStore';
import { SettingsPageContent } from './SettingsPages';
import { useSettingsStore } from '../store/settingsStore';
import { revealSettingText, searchSettings } from './settingsSearch';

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
      { id: 'myAttention', Icon: Bell },
      { id: 'keyboardShortcuts', Icon: Keyboard },
      { id: 'appearance', Icon: Palette },
      { id: 'desktopPet', Icon: Bird },
    ],
  },
  {
    groupKey: 'management',
    items: [
      { id: 'taskRuntime', Icon: Cpu },
      { id: 'models', Icon: Boxes },
      { id: 'memory', Icon: Brain },
      { id: 'computerUse', Icon: MousePointerClick },
      { id: 'builtInBrowser', Icon: Globe },
      { id: 'permissions', Icon: ShieldHalf },
      { id: 'network', Icon: Wifi },
      { id: 'usage', Icon: BarChart3 },
    ],
  },
  {
    groupKey: 'extensions',
    items: [
      { id: 'extensionManagement', Icon: LayoutGrid },
      { id: 'agent', Icon: Bot, beta: true },
      { id: 'hooks', Icon: Webhook },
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
    items: [
      { id: 'archived', Icon: Archive },
    ],
  },
];

export const SettingsLayout: React.FC = () => {
  const { t } = useTranslation();
  const settingsTab = useAppStore((s) => s.settingsTab);
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);
  const navigate = useAppStore((s) => s.navigate);
  const windowWidth = useAppStore((s) => s.windowWidth);
  const snapSettings = windowWidth < 780;
  const compactSettings = windowWidth >= 780 && windowWidth < 1040;
  const [navDrawerOpen, setNavDrawerOpen] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!navDrawerOpen) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setNavDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navDrawerOpen]);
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

  const navContent = (
    <>
      {!snapSettings && (
        <button
          type="button"
          className="sidebar-nav-row"
          style={{ fontWeight: 500 }}
          onClick={() => {
            void flushSettings();
            navigate('new-task');
          }}
        >
          <ArrowLeft size={15} />
          <span>{t('nav.backToApp')}</span>
        </button>
      )}

      <div style={{ position: 'relative' }}>
        <Search
          size={13}
          style={{
            position: 'absolute',
            left: 10,
            top: '50%',
            transform: 'translateY(-50%)',
            color: 'var(--text-muted)',
            pointerEvents: 'none',
          }}
        />
        <input
          className="qv-input"
          style={{ width: '100%', paddingLeft: 30, height: 32 }}
          placeholder={t('settings.searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query) {
              e.stopPropagation();
              setQuery('');
            } else if (e.key === 'Enter' && search.hits[0]) {
              openHit(
                search.hits[0].page as SettingsPageId,
                search.hits[0].kind === 'label' ? search.hits[0].text : t(`settings.pages.${search.hits[0].page}`),
              );
            }
          }}
          data-testid="settings-search"
          aria-label={t('settings.searchPlaceholder')}
        />
      </div>

      {query.trim() && (
        <div className="settings-search-results" data-testid="settings-search-results" role="list" aria-label={t('s25.settingsSearch.results')}>
          {search.hits.length === 0 && search.pages.size === 0 && (
            <div className="settings-search-empty">{t('s25.settingsSearch.none')}</div>
          )}
          {search.hits.slice(0, 12).map((hit) => (
            <button
              key={`${hit.page}:${hit.kind}:${hit.key}:${hit.text}`}
              type="button"
              role="listitem"
              className="settings-search-hit"
              data-testid="settings-search-hit"
              data-page={hit.page}
              data-kind={hit.kind}
              onClick={() => openHit(hit.page as SettingsPageId, hit.kind === 'label' ? hit.text : t(`settings.pages.${hit.page}`))}
            >
              <span className="settings-search-hit-text">{hit.kind === 'key' ? <code>{hit.text}</code> : hit.text}</span>
              <span className="settings-search-hit-page">{t(`settings.pages.${hit.page}`)}</span>
            </button>
          ))}
        </div>
      )}

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14, paddingBottom: 16 }}>
        {filteredGroups.map((group) => (
          <div key={group.groupKey} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div style={{ padding: '0 10px 4px', fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500 }}>
              {t(`settings.groups.${group.groupKey}`)}
            </div>
            {group.items.map(({ id, Icon, beta }) => {
              const active = settingsTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  className="sidebar-nav-row"
                  data-testid={`settings-nav-${id}`}
                  data-active={active}
                  style={{ justifyContent: 'space-between', paddingRight: 8 }}
                  onClick={() => {
                    setSettingsTab(id);
                    setNavDrawerOpen(false);
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                    <Icon size={15} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {t(`settings.pages.${id}`)}
                    </span>
                  </span>
                  {beta && <span className="qv-badge-beta">{t('common.beta')}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );

  return (
    <div
      className={`settings-shell${snapSettings ? ' settings-shell--snap' : ''}`}
      style={{ flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: snapSettings ? 'column' : 'row', gap: snapSettings ? 6 : 10, position: 'relative' }}
    >
      {snapSettings ? (
        <>
          <div className="settings-snap-bar">
            <button
              type="button"
              className="sidebar-nav-row settings-snap-back"
              onClick={() => {
                void flushSettings();
                navigate('new-task');
              }}
            >
              <ArrowLeft size={15} />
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
              <ChevronDown size={14} />
            </button>
          </div>
          {navDrawerOpen && (
            <div
              className="settings-nav-backdrop"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setNavDrawerOpen(false);
              }}
            >
              <aside className="settings-nav-drawer" data-testid="settings-nav-drawer">
                {navContent}
              </aside>
            </div>
          )}
        </>
      ) : (
        <aside
          style={{
            width: compactSettings ? 184 : 214,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            padding: '4px 4px 0 0',
            flexShrink: 0,
          }}
        >
          {navContent}
        </aside>
      )}

      {/* Settings Content inside rounded container */}
      <main
        className="main-surface"
        style={{
          overflowY: 'auto',
          overflowX: 'hidden',
          padding: snapSettings ? '14px 12px 28px' : compactSettings ? '20px 20px 36px' : '32px 36px 48px',
          position: 'relative',
        }}
      >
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
        <div className="settings-page-root" style={{ width: '100%', maxWidth: 710, margin: '0 auto' }}>
          <SettingsPageContent page={settingsTab} />
        </div>
      </main>
    </div>
  );
};
