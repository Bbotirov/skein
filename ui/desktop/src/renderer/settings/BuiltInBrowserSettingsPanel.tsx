import React from 'react';
import { useTranslation } from 'react-i18next';
import { Globe, ShieldCheck, Trash2 } from 'lucide-react';
import type { AppSettings } from '../../shared/settings';
import { Toggle } from '../components/Toggle';
import { confirmDialog } from '../components/ui/ConfirmDialog';
import { useAppStore } from '../store/appStore';
import { useBrowserStore } from '../store/browserStore';
import { cardStyle, sectionTitleStyle, SettingRow } from './SettingsPrimitives';

export interface BuiltInBrowserSettingsPanelProps {
  settings: AppSettings;
  update: (patch: Record<string, unknown>) => Promise<unknown>;
}

export const BuiltInBrowserSettingsPanel: React.FC<BuiltInBrowserSettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const clearData = useBrowserStore((s) => s.clearData);
  const browser = settings.inAppBrowser;

  const handleClearData = async () => {
    const confirmed = await confirmDialog({
      title: t('browser.settings.clearData'),
      body: t('browser.settings.clearDataConfirm'),
      confirmLabel: t('browser.settings.clearDataAction'),
      danger: true,
    });
    if (!confirmed) return;
    try {
      await clearData();
      pushToast(t('browser.toast.dataCleared'), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }} data-testid="settings-builtin-browser-page">
      <div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.builtInBrowser')}</h1>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
          {t('browser.settings.subtitle')}
        </div>
      </div>

      <div>
        <div style={sectionTitleStyle}>{t('browser.settings.behaviorTitle')}</div>
        <div style={cardStyle}>
          <SettingRow
            title={t('browser.settings.allowAgent')}
            desc={t('browser.settings.allowAgentDesc')}
          >
            <Toggle
              data-testid="settings-browser-allow-agent"
              checked={browser.allowAgent}
              onChange={(v) => void update({ inAppBrowser: { allowAgent: v } })}
            />
          </SettingRow>
          <SettingRow
            title={t('browser.settings.useForLinks')}
            desc={t('browser.settings.useForLinksDesc')}
          >
            <Toggle
              data-testid="settings-browser-links"
              checked={browser.useForTerminalLinks}
              onChange={(v) => void update({ inAppBrowser: { useForTerminalLinks: v } })}
            />
          </SettingRow>
          <SettingRow
            title={t('browser.settings.allowDownloads')}
            desc={t('browser.settings.allowDownloadsDesc')}
            last
          >
            <Toggle
              data-testid="settings-browser-allow-downloads"
              checked={browser.allowDownloads}
              onChange={(v) => void update({ inAppBrowser: { allowDownloads: v } })}
            />
          </SettingRow>
        </div>
      </div>

      <div>
        <div style={sectionTitleStyle}>{t('browser.settings.dataTitle')}</div>
        <div style={cardStyle}>
          <SettingRow
            title={t('browser.settings.clearData')}
            desc={t('browser.settings.clearDataDesc')}
            last
          >
            <button
              type="button"
              className="qv-btn"
              data-testid="settings-browser-clear-data"
              onClick={() => void handleClearData()}
            >
              <Trash2 size={14} />
              <span>{t('browser.settings.clearData')}</span>
            </button>
          </SettingRow>
        </div>
      </div>

      <div
        style={{
          ...cardStyle,
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'flex-start',
          gap: 10,
          fontSize: 12.5,
          color: 'var(--text-secondary)',
          lineHeight: 1.5,
        }}
      >
        <ShieldCheck size={16} style={{ color: 'var(--accent)', flexShrink: 0, marginTop: 2 }} />
        <div>
          <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 3, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Globe size={13} />
            <span>{t('browser.settings.securityTitle')}</span>
          </div>
          <div>{t('browser.settings.securityNote')}</div>
        </div>
      </div>
    </div>
  );
};
