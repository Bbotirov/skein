import React, { useRef, useState } from 'react';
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
import { DEFAULT_SHORTCUTS } from '../settings/VoiceAndAttentionPanels';
import { Menu, MenuItem } from './ui/Menu';

const SHORTCUT_DEFAULTS = new Map(DEFAULT_SHORTCUTS.map((d) => [d.id, d.defaultCombo]));

export const LeftRail: React.FC = () => {
  const { t } = useTranslation();
  const activeView = useAppStore((s) => s.activeView);
  const navigate = useAppStore((s) => s.navigate);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const displayName = useSettingsStore((s) => s.settings.profile.displayName || 'You');
  const petEnabled = useSettingsStore((s) => s.settings.desktopPet.enabled);
  const updateSettings = useSettingsStore((s) => s.update);
  const shortcutOverrides = useSettingsStore((s) => s.settings.shortcuts ?? {});

  const badge = useAttentionBadge();
  const [profileOpen, setProfileOpen] = useState(false);
  const profileBtnRef = useRef<HTMLButtonElement>(null);

  const shortcutFor = (id: string, fallback: string): string => {
    return shortcutOverrides[id] || SHORTCUT_DEFAULTS.get(id) || fallback;
  };

  const initialLetter = displayName.trim().charAt(0).toUpperCase() || 'Y';

  const coreNav: Array<{ id: MainView; label: string; Icon: React.ComponentType<React.SVGProps<SVGSVGElement> & { size?: number }> }> = [
    { id: 'new-task', label: t('nav.home'), Icon: Home },
    { id: 'my-attention', label: t('nav.myAttention'), Icon: Send },
    { id: 'extensions', label: t('nav.extensions'), Icon: LayoutGrid },
  ];

  return (
    <nav className="left-rail" aria-label={t('s28.nav.railAria')}>
      <button
        type="button"
        className="left-rail-new"
        title={`${t('nav.newTask')} (${shortcutFor('task.new', 'Ctrl+N')})`}
        aria-label={t('nav.newTask')}
        onClick={() => navigate('new-task')}
      >
        <Plus size={16} strokeWidth={2.4} aria-hidden="true" />
      </button>

      {coreNav.map(({ id, label, Icon }) => {
        const isActive = activeView === id || (id === 'new-task' && activeView === 'chat');
        return (
          <button
            key={id}
            type="button"
            className="left-rail-btn"
            data-active={isActive}
            aria-current={isActive ? 'page' : undefined}
            title={label}
            aria-label={label}
            onClick={() => navigate(id)}
            data-testid={`left-rail-${id}`}
          >
            <Icon size={16} aria-hidden="true" />
            {id === 'my-attention' && badge.label && (
              <span
                className="left-rail-badge"
                data-testid="attention-badge"
                aria-label={t('s28.nav.attentionCount', { count: badge.count })}
              >
                {badge.label}
              </span>
            )}
          </button>
        );
      })}

      <div className="left-rail-divider" aria-hidden="true" />

      <button
        type="button"
        className="left-rail-btn"
        data-active={activeView === 'automations'}
        aria-current={activeView === 'automations' ? 'page' : undefined}
        title={t('nav.automations')}
        aria-label={t('nav.automations')}
        onClick={() => navigate('automations')}
      >
        <Clock size={16} aria-hidden="true" />
      </button>

      <button
        type="button"
        className="left-rail-btn"
        data-active={activeView === 'repo-wiki'}
        aria-current={activeView === 'repo-wiki' ? 'page' : undefined}
        data-testid="left-rail-repo-wiki"
        title={t('s22d.wiki.navTitle')}
        aria-label={t('s22d.wiki.navTitle')}
        onClick={() => navigate('repo-wiki')}
      >
        <BookOpen size={16} aria-hidden="true" />
      </button>

      <div className="left-rail-profile">
        <button
          ref={profileBtnRef}
          type="button"
          className="left-rail-avatar"
          title={`${displayName} · ${t('menu.settings')}`}
          aria-label={t('s28.a11y.profileMenu')}
          aria-haspopup="menu"
          aria-expanded={profileOpen}
          onClick={() => setProfileOpen((v) => !v)}
        >
          {initialLetter}
        </button>

        {profileOpen && (
          <Menu
            open
            onClose={() => setProfileOpen(false)}
            label={t('s28.a11y.profileMenu')}
            anchorRef={profileBtnRef}
            returnFocusRef={profileBtnRef}
            className="left-rail-menu"
          >
            <div className="left-rail-menu-head">
              <div className="left-rail-menu-name">{displayName}</div>
              <div className="left-rail-menu-sub">{t('app.subtitle')}</div>
            </div>
            <div className="menu-separator" role="separator" />
            <MenuItem
              icon={<Settings size={14} aria-hidden="true" />}
              shortcut={shortcutFor('nav.settings', 'Ctrl+,')}
              onSelect={() => {
                setProfileOpen(false);
                navigate('settings', { settingsTab: 'profile' });
              }}
            >
              {t('menu.settings')}
            </MenuItem>
            <MenuItem
              icon={<Bird size={14} aria-hidden="true" />}
              data-testid="profile-menu-pet"
              data-pet-enabled={petEnabled ? 'true' : 'false'}
              onSelect={() => {
                setProfileOpen(false);
                void updateSettings({ desktopPet: { enabled: !petEnabled } });
              }}
            >
              {petEnabled ? t('s25.pet.hide') : t('s25.pet.show')}
            </MenuItem>
            <MenuItem
              onSelect={() => {
                setProfileOpen(false);
                setOpenModal('about');
              }}
            >
              {t('menu.about')}
            </MenuItem>
          </Menu>
        )}
      </div>
    </nav>
  );
};
