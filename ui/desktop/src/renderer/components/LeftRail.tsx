import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Plus,
  Home,
  Send,
  LayoutGrid,
  Clock,
  Settings,
  Bird,
  BookOpen,
} from 'lucide-react';
import { useAppStore, type MainView } from '../store/appStore';
import { useSettingsStore } from '../store/settingsStore';
import { useAttentionBadge } from '../hooks/useAttentionBadge';

export const LeftRail: React.FC = () => {
  const { t } = useTranslation();
  const activeView = useAppStore((s) => s.activeView);
  const navigate = useAppStore((s) => s.navigate);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const displayName = useSettingsStore((s) => s.settings.profile.displayName || 'You');
  const petEnabled = useSettingsStore((s) => s.settings.desktopPet.enabled);
  const updateSettings = useSettingsStore((s) => s.update);

  const badge = useAttentionBadge();
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!profileOpen) return;
    const close = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [profileOpen]);

  const initialLetter = displayName.trim().charAt(0).toUpperCase() || 'Y';

  const coreNav: Array<{ id: MainView; label: string; Icon: React.FC<{ size?: number }> }> = [
    { id: 'new-task', label: t('nav.home'), Icon: Home },
    { id: 'my-attention', label: t('nav.myAttention'), Icon: Send },
    { id: 'extensions', label: t('nav.extensions'), Icon: LayoutGrid },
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
            data-testid={`left-rail-${id}`}
            style={{ position: 'relative' }}
          >
            <Icon size={16} />
            {id === 'my-attention' && badge.label && (
              <span className="left-rail-badge" data-testid="attention-badge" aria-label={`${badge.count} waiting`}>
                {badge.label}
              </span>
            )}
          </button>
        );
      })}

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

      <button
        type="button"
        className="left-rail-btn"
        data-active={activeView === 'repo-wiki'}
        data-testid="left-rail-repo-wiki"
        title={t('s22d.wiki.navTitle')}
        aria-label={t('s22d.wiki.navTitle')}
        onClick={() => navigate('repo-wiki')}
      >
        <BookOpen size={16} />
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
              data-testid="profile-menu-pet"
              data-pet-enabled={petEnabled ? 'true' : 'false'}
              onClick={() => {
                setProfileOpen(false);
                void updateSettings({ desktopPet: { enabled: !petEnabled } });
              }}
            >
              <span className="menu-item-left">
                <Bird size={14} />
                <span>{petEnabled ? t('s25.pet.hide') : t('s25.pet.show')}</span>
              </span>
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
