import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Plus,
  Home,
  Bot,
  Send,
  LayoutGrid,
  GitFork,
  BookOpen,
  AppWindow,
  MoreHorizontal,
  Clock,
  Check,
  Settings,
} from 'lucide-react';
import { useAppStore, type MainView } from '../store/appStore';
import { useSettingsStore } from '../store/settingsStore';

export const LeftRail: React.FC = () => {
  const { t } = useTranslation();
  const activeView = useAppStore((s) => s.activeView);
  const pinnedRailItems = useAppStore((s) => s.pinnedRailItems);
  const navigate = useAppStore((s) => s.navigate);
  const togglePinRailItem = useAppStore((s) => s.togglePinRailItem);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const displayName = useSettingsStore((s) => s.settings.profile.displayName || 'Bbotirov');

  const [moreOpen, setMoreOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moreOpen && !profileOpen) return;
    const close = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [moreOpen, profileOpen]);

  const initialLetter = displayName.trim().charAt(0).toUpperCase() || 'B';

  const coreNav: Array<{ id: MainView; label: string; Icon: React.FC<{ size?: number }> }> = [
    { id: 'new-task', label: t('nav.home'), Icon: Home },
    { id: 'qbot', label: t('nav.qbot'), Icon: Bot },
    { id: 'my-attention', label: t('nav.myAttention'), Icon: Send },
    { id: 'extensions', label: t('nav.extensions'), Icon: LayoutGrid },
  ];

  const optionalNav: Array<{ id: 'repo-wiki' | 'knowledge-base' | 'sites'; label: string; Icon: React.FC<{ size?: number }> }> = [
    { id: 'repo-wiki', label: t('nav.repoWiki'), Icon: GitFork },
    { id: 'knowledge-base', label: t('nav.knowledgeBase'), Icon: BookOpen },
    { id: 'sites', label: t('nav.sites'), Icon: AppWindow },
  ];

  return (
    <div className="left-rail" aria-label="Primary rail">
      <button
        type="button"
        className="left-rail-new"
        title={`${t('nav.newTask')} (Ctrl+N)`}
        aria-label={t('nav.newTask')}
        onClick={() => navigate('new-task')}
      >
        <Plus size={16} strokeWidth={2.4} />
      </button>

      {coreNav.map(({ id, label, Icon }) => {
        const isActive = activeView === id || (id === 'new-task' && activeView === 'chat');
        return (
          <button
            key={id}
            type="button"
            className="left-rail-btn"
            data-active={isActive}
            title={label}
            aria-label={label}
            onClick={() => navigate(id)}
          >
            <Icon size={16} />
          </button>
        );
      })}

      {optionalNav
        .filter((item) => pinnedRailItems.includes(item.id))
        .map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className="left-rail-btn"
            data-active={activeView === id}
            title={label}
            aria-label={label}
            onClick={() => navigate(id)}
          >
            <Icon size={16} />
          </button>
        ))}

      <div ref={moreRef} style={{ position: 'relative' }}>
        <button
          type="button"
          className="left-rail-btn"
          title={t('nav.more')}
          aria-label={t('nav.more')}
          onClick={() => setMoreOpen((v) => !v)}
        >
          <MoreHorizontal size={16} />
        </button>

        {moreOpen && (
          <div className="menu-popup" style={{ left: 54, bottom: 80, minWidth: 195 }}>
            <div style={{ padding: '4px 10px', fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>
              {t('nav.pinItems')}
            </div>
            {optionalNav.map((item) => {
              const pinned = pinnedRailItems.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  className="menu-item"
                  onClick={() => togglePinRailItem(item.id)}
                >
                  <span className="menu-item-left">
                    <item.Icon size={14} />
                    <span>{item.label}</span>
                  </span>
                  {pinned && <Check size={14} style={{ color: 'var(--accent)' }} />}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div style={{ width: 20, height: 1, background: 'var(--border-subtle)', margin: '2px 0' }} />

      <button
        type="button"
        className="left-rail-btn"
        data-active={activeView === 'automations'}
        title={t('nav.automations')}
        aria-label={t('nav.automations')}
        onClick={() => navigate('automations')}
      >
        <Clock size={16} />
      </button>

      <div ref={profileRef} style={{ position: 'relative', marginTop: 2 }}>
        <button
          type="button"
          title={`${displayName} · Settings`}
          aria-label="Profile & Settings"
          onClick={() => setProfileOpen((v) => !v)}
          style={{
            width: 26,
            height: 26,
            borderRadius: 9999,
            background: 'var(--bg-active)',
            border: '1px solid var(--border-strong)',
            color: 'var(--text-primary)',
            display: 'grid',
            placeItems: 'center',
            fontSize: 11.5,
            fontWeight: 600,
          }}
        >
          {initialLetter}
        </button>

        {profileOpen && (
          <div className="menu-popup" style={{ left: 54, bottom: 16, minWidth: 200 }}>
            <div style={{ padding: '6px 10px' }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>{displayName}</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('app.subtitle')}</div>
            </div>
            <div className="menu-separator" />
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setProfileOpen(false);
                navigate('settings', { settingsTab: 'profile' });
              }}
            >
              <span className="menu-item-left">
                <Settings size={14} />
                <span>{t('menu.settings')}</span>
              </span>
              <span className="menu-shortcut">Ctrl+,</span>
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setProfileOpen(false);
                setOpenModal('about');
              }}
            >
              <span>{t('menu.about')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
