import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Search,
  User,
  SlidersHorizontal,
  Bell,
  Keyboard,
  Palette,
  Mic,
  Bird,
  Download,
  Cpu,
  Boxes,
  Brain,
  MousePointerClick,
  Globe,
  Wifi,
  LayoutGrid,
  Bot,
  Users,
  Anchor,
  Smartphone,
  Server,
  MonitorSmartphone,
  CloudOff,
  GitBranch,
  FolderGit2,
  Database,
  ShieldCheck,
  Archive,
  FlaskConical,
} from 'lucide-react';
import { useAppStore, type SettingsPageId } from '../store/appStore';
import { SettingsPageContent } from './SettingsPages';

interface SettingsNavItem {
  id: SettingsPageId;
  Icon: React.FC<{ size?: number }>;
  beta?: boolean;
}

interface SettingsGroup {
  groupKey: 'account' | 'management' | 'extensions' | 'devices' | 'coding' | 'other';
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
      { id: 'voice', Icon: Mic },
      { id: 'desktopPet', Icon: Bird },
      { id: 'dataImport', Icon: Download },
    ],
  },
  {
    groupKey: 'management',
    items: [
      { id: 'taskRuntime', Icon: Cpu },
      { id: 'models', Icon: Boxes },
      { id: 'memory', Icon: Brain },
      { id: 'computerUse', Icon: MousePointerClick },
      { id: 'builtinBrowser', Icon: Globe },
      { id: 'network', Icon: Wifi },
    ],
  },
  {
    groupKey: 'extensions',
    items: [
      { id: 'extensionManagement', Icon: LayoutGrid },
      { id: 'agent', Icon: Bot, beta: true },
      { id: 'agentTeam', Icon: Users, beta: true },
      { id: 'hooks', Icon: Anchor },
    ],
  },
  {
    groupKey: 'devices',
    items: [
      { id: 'mobile', Icon: Smartphone },
      { id: 'sshServers', Icon: Server },
      { id: 'remoteDevices', Icon: MonitorSmartphone },
      { id: 'cloud', Icon: CloudOff },
    ],
  },
  {
    groupKey: 'coding',
    items: [
      { id: 'git', Icon: GitBranch },
      { id: 'worktrees', Icon: FolderGit2 },
      { id: 'workspaceIndex', Icon: Database },
      { id: 'codeSecurity', Icon: ShieldCheck },
    ],
  },
  {
    groupKey: 'other',
    items: [
      { id: 'archived', Icon: Archive },
      { id: 'experiments', Icon: FlaskConical },
    ],
  },
];

export const SettingsLayout: React.FC = () => {
  const { t } = useTranslation();
  const settingsTab = useAppStore((s) => s.settingsTab);
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);
  const navigate = useAppStore((s) => s.navigate);
  const [query, setQuery] = useState('');

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return GROUPS;
    return GROUPS.map((g) => ({
      ...g,
      items: g.items.filter((item) => t(`settings.pages.${item.id}`).toLowerCase().includes(q)),
    })).filter((g) => g.items.length > 0);
  }, [query, t]);

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: 10 }}>
      {/* Settings Sidebar */}
      <aside
        style={{
          width: 214,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          padding: '4px 4px 0 0',
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          className="sidebar-nav-row"
          style={{ fontWeight: 500 }}
          onClick={() => navigate('new-task')}
        >
          <ArrowLeft size={15} />
          <span>{t('nav.backToApp')}</span>
        </button>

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
          />
        </div>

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
                    data-active={active}
                    style={{ justifyContent: 'space-between', paddingRight: 8 }}
                    onClick={() => setSettingsTab(id)}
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
      </aside>

      {/* Settings Content inside rounded container */}
      <main className="main-surface" style={{ overflowY: 'auto', padding: '32px 36px 48px' }}>
        <div className="settings-page-root" style={{ width: '100%', maxWidth: 710, margin: '0 auto' }}>
          <SettingsPageContent page={settingsTab} />
        </div>
      </main>
    </div>
  );
};
