import { confirmDialog } from '../components/ui/ConfirmDialog';
import { HooksSettingsPanel } from '../components/HooksPanels';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Bell,
  ChevronDown,
  FolderOpen,
  HelpCircle,
  Moon,
  Pencil,
  Shield,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import qoduck1 from '../../../resources/branding/Qoduck01-Dwn546pz.webp';
import qoduck2 from '../../../resources/branding/Qoduck02-D2T2IjPH.webp';
import qoduck3 from '../../../resources/branding/Qoduck03-CaD-CBFW.webp';
import qoduck4 from '../../../resources/branding/Qoduck04-C0t6fpyv.webp';
import type { AppLanguage, ThemeMode, ThemeName } from '../../shared/settings';
import type { SafeProviderView } from '../../shared/models';
import type { SettingsPageId } from '../store/appStore';
import { useAppStore } from '../store/appStore';
import { useSettingsStore } from '../store/settingsStore';
import { useSessionStore } from '../store/sessionStore';
import { Toggle } from '../components/Toggle';
import { DesktopPetSettingsPanel } from './DesktopPetSettingsPanel';
import { PermissionsSettingsPanel } from './PermissionsSettingsPanel';
import { ComputerUseSettingsPanel } from './ComputerUseSettingsPanel';
import { BuiltInBrowserSettingsPanel } from './BuiltInBrowserSettingsPanel';
import { AgentsSettingsPanel, MemoryAndRulesPanel } from './KnowledgeSettingsPanels';
import { cardStyle, SettingRow } from './SettingsPrimitives';
import { TaskRuntimeSettingsPanel } from './TaskRuntimeSettingsPanel';
import { ArchivedSettingsPanel } from './ArchivedSettingsPanel';
import { UsageSettingsPanel } from './UsageSettingsPanel';
import {
  KeyboardShortcutsPanel,
  MyAttentionSettingsPanel,
} from './VoiceAndAttentionPanels';
import {
  ExtensionManagementPanel,
  NetworkSettingsPanel,
} from './NetworkAndExtensionsPanels';
import {
  CodeSecuritySettingsPanel,
  GitSettingsPanel,
  WorkspaceIndexSettingsPanel,
  WorktreesSettingsPanel,
} from './CodingAndDevicesPanels';
import { Select } from '../components/ui/Select';

const ThemePreviewCard: React.FC<{
  theme: ThemeName;
  label: string;
  selected: boolean;
  mode: ThemeMode;
  onSelect: () => void;
}> = ({ theme, label, selected, mode, onSelect }) => {
  const palette: Record<ThemeName, { darkBg: string; lightBg: string; accent: string; cardDark: string; cardLight: string }> = {
    forest: { darkBg: '#191B1A', lightBg: '#F2F4F2', accent: '#4D9C61', cardDark: '#212622', cardLight: '#FFFFFF' },
    mint: { darkBg: '#0B110E', lightBg: '#E6F5F0', accent: '#62C9A8', cardDark: '#151E1A', cardLight: '#F9FBF9' },
    bee: { darkBg: '#10110E', lightBg: '#F3F4EA', accent: '#E6CE6A', cardDark: '#1D1F1A', cardLight: '#FFFFFF' },
    parchment: { darkBg: '#151310', lightBg: '#F1F0ED', accent: '#E08A68', cardDark: '#201C18', cardLight: '#FBFBFA' },
  };
  const c = palette[theme];
  const bg = mode === 'dark' ? c.darkBg : c.lightBg;
  const card = mode === 'dark' ? c.cardDark : c.cardLight;

  return (
    <button type="button" onClick={onSelect} style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div
        style={{
          height: 82,
          borderRadius: 10,
          background: bg,
          border: selected ? `1.5px solid ${c.accent}` : '1px solid var(--border-default)',
          padding: 10,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          position: 'relative',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ width: '58%', height: 6, borderRadius: 3, background: c.accent }} />
          <div
            style={{
              width: 12,
              height: 12,
              borderRadius: 9999,
              border: selected ? `3.5px solid ${c.accent}` : '1.5px solid var(--border-strong)',
              background: selected ? (mode === 'dark' ? '#10110E' : '#FFFFFF') : 'transparent',
            }}
          />
        </div>
        <div
          style={{
            borderRadius: 6,
            background: card,
            padding: 6,
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <div style={{ width: '70%', height: 4, borderRadius: 2, background: 'rgba(137,135,122,0.55)' }} />
          <div style={{ width: '48%', height: 4, borderRadius: 2, background: 'rgba(137,135,122,0.35)' }} />
        </div>
      </div>
      <span style={{ fontSize: 12.5, fontWeight: selected ? 600 : 400, color: selected ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
        {label}
      </span>
    </button>
  );
};

export const SettingsPageContent: React.FC<{ page: SettingsPageId }> = ({ page }) => {
  const { t } = useTranslation();
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  const reset = useSettingsStore((s) => s.reset);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const pushToast = useAppStore((s) => s.pushToast);


  const [safeProviders, setSafeProviders] = useState<SafeProviderView[]>([]);
  const [appInfoDataDir, setAppInfoDataDir] = useState<string | null>(null);

  useEffect(() => {
    if (page !== 'general') return;
    void window.qoder.app
      ?.getInfo()
      .then((info) => setAppInfoDataDir(info.dataDir))
      .catch(() => undefined);
  }, [page]);

  useEffect(() => {
    if (page !== 'models') return;
    void window.qoder.models
      .list()
      .then((res) => setSafeProviders(res.providers))
      .catch(() => undefined);
  }, [page, settings.model.providers]);

  if (page === 'general') {
    const g = settings.general;
    const appDataDir = appInfoDataDir;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.general.title')}</h1>

        <div>
          <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>{t('settings.general.notifications')}</div>
          <div style={cardStyle}>
            <SettingRow
              icon={<Bell size={14} />}
              title={t('settings.general.turnCompletion')}
              desc={t('settings.general.turnCompletionDesc')}
            >
              <Select
                className="qv-select"
                value={g.notifications.turnCompletion}
                onChange={(e) => void update({ general: { notifications: { turnCompletion: e.target.value } } })}
              >
                <option value="onlyWhenUnfocused">{t('settings.general.onlyWhenUnfocused')}</option>
                <option value="always">{t('settings.general.always')}</option>
                <option value="never">{t('settings.general.never')}</option>
              </Select>
            </SettingRow>
            <SettingRow
              icon={<ShieldCheck size={14} />}
              title={t('settings.general.permissionRequest')}
              desc={t('settings.general.permissionRequestDesc')}
            >
              <Toggle
                testId="notif-permissionRequest"
                checked={g.notifications.permissionRequest}
                onChange={(v) => void update({ general: { notifications: { permissionRequest: v } } })}
              />
            </SettingRow>
            <SettingRow
              icon={<HelpCircle size={14} />}
              title={t('settings.general.waitingForAnswer')}
              desc={t('settings.general.waitingForAnswerDesc')}
            >
              <Toggle
                testId="notif-waitingForAnswer"
                checked={g.notifications.waitingForAnswer}
                onChange={(v) => void update({ general: { notifications: { waitingForAnswer: v } } })}
              />
            </SettingRow>
            <SettingRow
              icon={<Bell size={14} />}
              title={t('settings.general.automationResult')}
              desc={t('settings.general.automationResultDesc')}
            >
              <Toggle
                testId="notif-automationResult"
                checked={g.notifications.automationResult !== false}
                onChange={(v) => void update({ general: { notifications: { automationResult: v } } })}
              />
            </SettingRow>
            <SettingRow
              icon={<Bell size={14} />}
              title={t('settings.general.goalLimit')}
              desc={t('settings.general.goalLimitDesc')}
              last
            >
              <Toggle
                testId="notif-goalLimit"
                checked={g.notifications.goalLimit !== false}
                onChange={(v) => void update({ general: { notifications: { goalLimit: v } } })}
              />
            </SettingRow>
          </div>
        </div>

        <div>
          <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>{t('settings.general.privacy')}</div>
          <div style={cardStyle}>
            <SettingRow
              icon={<Shield size={14} />}
              title={t('settings.general.dataSharing')}
              desc={t('settings.general.dataSharingDesc')}
              last
            >
              <span data-testid="settings-data-sharing" data-value={g.privacy.dataSharing} style={{ fontSize: 12, color: 'var(--text-muted)', maxWidth: 260, textAlign: 'right' }}>
                {g.privacy.dataSharing === 'off' ? t('s25.general.sharingOff') : t('s25.general.sharingLocal')}
              </span>
            </SettingRow>
          </div>
        </div>

        <div>
          <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>{t('settings.general.localData')}</div>
          <div style={cardStyle}>
            <SettingRow
              icon={<FolderOpen size={14} />}
              title={t('settings.general.dataLocation')}
              desc={appDataDir ?? '…'}
            >
              <button type="button" className="qv-btn" onClick={() => void window.qoder.app.openDataDir()}>
                <FolderOpen size={14} /> {t('settings.general.openFolder')}
              </button>
            </SettingRow>
            <SettingRow
              icon={<FolderOpen size={14} />}
              title={t('settings.general.newTaskFileLocation')}
              desc={g.newTaskFileLocation || t('s25.general.newTaskDefault')}
            >
              {g.newTaskFileLocation && (
                <button type="button" className="qv-btn" data-testid="settings-new-task-location-reset" onClick={() => void update({ general: { newTaskFileLocation: '' } })}>
                  {t('s25.general.useDefault')}
                </button>
              )}
              <button
                type="button"
                className="qv-btn"
                data-testid="settings-new-task-location"
                onClick={async () => {
                  const picked = await window.qoder.workspace.pickFolder();
                  if (picked) void update({ general: { newTaskFileLocation: picked } });
                }}
              >
                {t('common.edit')}
              </button>
            </SettingRow>
            <SettingRow title={t('settings.general.onWindowClose')} last>
              <Select
                className="qv-select"
                value={g.tray.onWindowClose}
                onChange={(e) => void update({ general: { tray: { onWindowClose: e.target.value } } })}
              >
                <option value="quit">{t('settings.general.quitApp')}</option>
                <option value="minimizeToTray">{t('settings.general.minimizeToTray')}</option>
              </Select>
            </SettingRow>
          </div>
        </div>
      </div>
    );
  }

  if (page === 'appearance') {
    const a = settings.appearance;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.appearance.title')}</h1>
        <div style={{ fontSize: 13.5, fontWeight: 600 }}>{t('settings.appearance.interfaceStyle')}</div>

        <div style={cardStyle}>
          <div style={{ padding: '14px 18px', borderBottom: '1px dashed var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 500 }}>{t('settings.appearance.themeMode')}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('settings.appearance.themeModeDesc')}</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="qv-btn"
                  onClick={() => void update({ appearance: { themeMode: a.themeMode === 'dark' ? 'light' : 'dark' } })}
                >
                  {a.themeMode === 'dark' ? <Moon size={14} /> : <Sun size={14} />}
                  <span>{a.themeMode === 'dark' ? t('settings.appearance.dark') : t('settings.appearance.light')}</span>
                  <ChevronDown size={13} style={{ color: 'var(--text-muted)' }} />
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
              {(['forest', 'mint', 'bee', 'parchment'] as ThemeName[]).map((themeKey) => (
                <ThemePreviewCard
                  key={themeKey}
                  theme={themeKey}
                  label={t(`settings.appearance.themes.${themeKey}`)}
                  selected={a.theme === themeKey}
                  mode={a.themeMode}
                  onSelect={() => void update({ appearance: { theme: themeKey } })}
                />
              ))}
            </div>
          </div>

          <SettingRow title={t('settings.appearance.terminalTheme')} desc={t('settings.appearance.terminalThemeDesc')}>
            <Select
              className="qv-select"
              value={a.terminalTheme}
              onChange={(e) => void update({ appearance: { terminalTheme: e.target.value } })}
            >
              <option value="follow">{t('settings.appearance.followTheme')}</option>
              <option value="dark">{t('settings.appearance.dark')}</option>
              <option value="light">{t('settings.appearance.light')}</option>
            </Select>
          </SettingRow>

          <SettingRow title={t('settings.appearance.language')} desc={t('settings.appearance.languageDesc')}>
            <Select
              className="qv-select"
              value={a.language}
              onChange={(e) => void update({ appearance: { language: e.target.value as AppLanguage } })}
            >
              <option value="en">English</option>
              <option value="ru">Русский</option>
            </Select>
          </SettingRow>

          <SettingRow title={t('settings.appearance.fontStyle')} desc={t('settings.appearance.fontStyleDesc')}>
            <Select
              className="qv-select"
              value={a.fontStyle}
              onChange={(e) => void update({ appearance: { fontStyle: e.target.value } })}
            >
              <option value="sans">{t('s24i.settingsPages.sans')}</option>
              <option value="serif">{t('s24i.settingsPages.serif')}</option>
              <option value="mono">{t('s24i.settingsPages.mono')}</option>
            </Select>
          </SettingRow>

          <SettingRow title={t('settings.appearance.textSize')} desc={t('settings.appearance.textSizeDesc')}>
            <Select
              className="qv-select"
              value={a.textSize}
              onChange={(e) => void update({ appearance: { textSize: e.target.value } })}
            >
              <option value="small">{t('s24i.settingsPages.small')}</option>
              <option value="medium">{t('s24i.settingsPages.medium')}</option>
              <option value="large">{t('s24i.settingsPages.large')}</option>
            </Select>
          </SettingRow>

          <SettingRow title={t('settings.appearance.contentWidth')} desc={t('settings.appearance.contentWidthDesc')}>
            <Select
              className="qv-select"
              value={a.contentWidth}
              onChange={(e) => void update({ appearance: { contentWidth: e.target.value } })}
            >
              <option value="standard">{t('s24i.settingsPages.standard')}</option>
              <option value="wide">{t('s24i.settingsPages.wide')}</option>
              <option value="fluid">{t('s24i.settingsPages.fluid')}</option>
            </Select>
          </SettingRow>

          <SettingRow title={t('settings.appearance.fileIcons')} desc={t('settings.appearance.fileIconsDesc')} last>
            <Select
              className="qv-select"
              value={a.fileIcons}
              onChange={(e) => void update({ appearance: { fileIcons: e.target.value } })}
            >
              <option value="qoder">Qoder</option>
              <option value="seti">Seti</option>
            </Select>
          </SettingRow>
        </div>
      </div>
    );
  }

  if (page === 'models') {
    const defaultModelId = settings.model.defaultModelId;
    const modelIdOf = (providerId: string) =>
      settings.model.customModels.find((m) => m.providerId === providerId)?.id ?? '';
    const refresh = async () => setSafeProviders((await window.qoder.models.list()).providers);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }} data-testid="settings-page-models">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.models.title')}</h1>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
              {t('settings.models.subtitle')}
            </p>
          </div>
          <button
            type="button"
            className="qv-btn qv-btn-accent"
            data-testid="settings-add-model"
            onClick={() => setOpenModal('addModel')}
          >
            {t('settings.models.addModel')}
          </button>
        </div>

        {safeProviders.length === 0 ? (
          <div
            data-testid="models-empty"
            style={{ ...cardStyle, padding: '40px 24px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}
          >
            <div style={{ fontSize: 15, fontWeight: 600 }}>{t('settings.models.emptyTitle')}</div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', maxWidth: 420 }}>{t('settings.models.emptyDesc')}</div>
            <button type="button" className="qv-btn qv-btn-accent" onClick={() => setOpenModal('addModel')}>
              {t('settings.models.emptyCta')}
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="models-list">
            {safeProviders.map((p) => {
              const modelId = p.models[0] ?? '';
              const isDefault = Boolean(defaultModelId) && modelIdOf(p.id) === defaultModelId;
              const keyBadge = p.keySource === 'env' && p.hasKey ? `${t('settings.models.keyFromEnv')}` : p.maskedKey;
              return (
                <div
                  key={p.id}
                  data-testid="models-row"
                  data-provider-id={p.id}
                  style={{ ...cardStyle, padding: '14px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 14, fontWeight: 600 }}>{p.label}</span>
                      {isDefault && (
                        <span style={{ fontSize: 11, color: 'var(--accent)', background: 'var(--accent-dim)', padding: '1px 6px', borderRadius: 5 }}>
                          {t('settings.models.defaultBadge')}
                        </span>
                      )}
                      {keyBadge ? (
                        <code style={{ fontSize: 11.5, color: 'var(--text-muted)', background: 'var(--bg-app)', padding: '1px 6px', borderRadius: 5 }}>
                          {keyBadge}
                        </code>
                      ) : (
                        <span style={{ fontSize: 11, color: 'var(--danger-soft)', background: 'var(--bg-app)', border: '1px solid var(--border-subtle)', padding: '1px 6px', borderRadius: 5 }}>
                          {t('settings.models.noKeyBadge')}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {p.host} · {modelId}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    {!isDefault && modelIdOf(p.id) && (
                      <button
                        type="button"
                        className="qv-btn"
                        onClick={() => void update({ model: { defaultModelId: modelIdOf(p.id) } })}
                      >
                        {t('settings.models.makeDefault')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="qv-btn"
                      onClick={async () => {
                        const res = await window.qoder.models.validateProvider(p.id);
                        pushToast(res.message, res.ok ? 'success' : 'error');
                      }}
                    >
                      {t('settings.models.test')}
                    </button>
                    <button
                      type="button"
                      className="qv-btn"
                      data-testid="models-row-edit"
                      aria-label={t('settings.models.edit', { name: p.label })}
                      title={t('settings.models.edit', { name: p.label })}
                      onClick={() => useAppStore.getState().openModelEditor(p.id)}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      className="qv-btn"
                      data-testid="models-row-delete"
                      aria-label={t('settings.models.deleteProvider', { name: p.label })}
                      title={t('settings.models.deleteProvider', { name: p.label })}
                      onClick={async () => {
                        if (!(await confirmDialog({ title: t('s24.confirm.genericTitle'), body: t('settings.models.deleteProviderConfirm', { name: p.label }), confirmLabel: t('s24.confirm.actionDelete'), danger: true }))) return;
                        await window.qoder.models.deleteProvider(p.id);
                        await refresh();
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (page === 'profile') {
    const profileAvatars = [
      { id: 'qoduck-01', label: 'Qoduck Classic', src: qoduck1 },
      { id: 'qoduck-02', label: 'Qoduck Calm', src: qoduck2 },
      { id: 'qoduck-03', label: 'Qoduck Focus', src: qoduck3 },
      { id: 'qoduck-04', label: 'Qoduck Spark', src: qoduck4 },
    ];
    const currentAvatar =
      profileAvatars.find((item) => item.id === settings.profile.avatarId) ?? profileAvatars[0];

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }} data-testid="settings-page-profile">
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.profile')}</h1>

        <div
          style={{
            ...cardStyle,
            padding: '16px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: 9999,
                background: 'var(--bg-app)',
                border: '2px solid var(--accent)',
                display: 'grid',
                placeItems: 'center',
                overflow: 'hidden',
                flexShrink: 0,
              }}
            >
              <img
                src={currentAvatar.src}
                alt={currentAvatar.label}
                style={{ width: '84%', height: '84%', objectFit: 'contain' }}
              />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 16, fontWeight: 600 }}>
                  {settings.profile.displayName || t('s24.profile.you')}
                </span>
                <span className="qv-badge-beta">{t('s24.profile.badge')}</span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                {t('s24.profile.stored')}
              </div>
            </div>
          </div>
          <span className="qv-btn" style={{ height: 28, fontSize: 12, color: 'var(--text-muted)' }}>
            <ShieldCheck size={14} /> {t('s24.profile.local')}
          </span>
        </div>

        <div style={cardStyle}>
          <SettingRow title={t('s24.profile.avatar')} desc={t('s24.profile.avatarDesc')}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {profileAvatars.map((item) => {
                const selected = currentAvatar.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.label}
                    aria-label={item.label}
                    onClick={() => void update({ profile: { avatarId: item.id } })}
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 9999,
                      background: 'var(--bg-app)',
                      border: selected
                        ? '2px solid var(--accent)'
                        : '1px solid var(--border-default)',
                      display: 'grid',
                      placeItems: 'center',
                      overflow: 'hidden',
                    }}
                  >
                    <img
                      src={item.src}
                      alt={item.label}
                      style={{ width: '82%', height: '82%', objectFit: 'contain' }}
                    />
                  </button>
                );
              })}
            </div>
          </SettingRow>
          <SettingRow title={t('s24.profile.name')} desc={t('s24.profile.nameDesc')}>
            <input
              className="qv-input"
              value={settings.profile.displayName}
              onChange={(e) => void update({ profile: { displayName: e.target.value } })}
            />
          </SettingRow>
          <SettingRow title={t('s24.profile.reset')} desc={t('s24.profile.resetDesc')} last>
            <button
              type="button"
              className="qv-btn qv-btn-outline-danger"
              data-testid="settings-reset-all"
              onClick={async () => {
                const step1 = await confirmDialog({
                  title: t('s24.confirm.resetTitle'),
                  body: t('s24.confirm.resetBody'),
                  items: t('s24.confirm.resetItems', { returnObjects: true }) as string[],
                  confirmLabel: t('s24.confirm.continue'),
                  danger: true,
                  testId: 'confirm-reset-step1',
                });
                if (!step1) return;
                const step2 = await confirmDialog({
                  title: t('s24.confirm.resetTitle'),
                  typeToConfirm: 'RESET',
                  typeHint: t('s24.confirm.resetStep2'),
                  confirmLabel: t('s24.confirm.resetAction'),
                  danger: true,
                  testId: 'confirm-reset-step2',
                });
                if (!step2) return;
                await reset();
                pushToast(t('s24.confirm.resetDone'), 'success');
              }}
            >
              {t('common.resetDefaults')}
            </button>
          </SettingRow>
        </div>
      </div>
    );
  }

  if (page === 'desktopPet') {
    return <DesktopPetSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'memory') {
    const sessState = useSessionStore.getState();
    const activeWsCwd = sessState.workspaces.find((w) => w.id === sessState.activeWorkspaceId)?.path;
    const activeTaskCwd = sessState.tasks.find((x) => x.id === sessState.activeTaskId)?.cwd;
    return <MemoryAndRulesPanel settings={settings} update={update} activeCwd={activeWsCwd ?? activeTaskCwd} />;
  }

  if (page === 'hooks') {
    const sessState = useSessionStore.getState();
    const activeWsCwd = sessState.workspaces.find((w) => w.id === sessState.activeWorkspaceId)?.path;
    return <HooksSettingsPanel activeCwd={activeWsCwd} />;
  }

  if (page === 'agent') {
    return <AgentsSettingsPanel />;
  }

  if (page === 'extensionManagement') {
    const workspaces = useSessionStore.getState().workspaces;
    const activeWsId = useSessionStore.getState().activeWorkspaceId;
    const activeCwd = workspaces.find((w) => w.id === activeWsId)?.path;
    return <ExtensionManagementPanel settings={settings} update={update} activeCwd={activeCwd} />;
  }

  if (page === 'permissions') {
    return <PermissionsSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'computerUse') {
    return <ComputerUseSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'builtInBrowser') {
    return <BuiltInBrowserSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'archived') {
    return <ArchivedSettingsPanel />;
  }

  if (page === 'taskRuntime') {
    return <TaskRuntimeSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'myAttention') {
    return <MyAttentionSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'usage') {
    return <UsageSettingsPanel />;
  }

  if (page === 'network') {
    return <NetworkSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'git') {
    return <GitSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'keyboardShortcuts') {
    return <KeyboardShortcutsPanel settings={settings} update={update} />;
  }

  if (page === 'worktrees') {
    return <WorktreesSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'workspaceIndex') {
    return <WorkspaceIndexSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'codeSecurity') {
    return <CodeSecuritySettingsPanel settings={settings} update={update} />;
  }

  return null;
};
