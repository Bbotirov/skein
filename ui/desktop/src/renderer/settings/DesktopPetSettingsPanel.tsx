import React from 'react';
import { useTranslation } from 'react-i18next';
import { Sliders, MessageSquare } from 'lucide-react';
import type { AppSettings } from '../../shared/settings';
import qoduckIcon from '../../../resources/pet/idle-still-CxxUmdSF.webp';
import { Toggle } from '../components/Toggle';
import { cardStyle, lastRowStyle, rowStyle } from './SettingsPrimitives';

export const DesktopPetSettingsPanel: React.FC<{
  settings: AppSettings;
  update: (patch: Record<string, unknown>) => Promise<unknown>;
}> = ({ settings, update }) => {
  const { t } = useTranslation();
  const dp = settings.desktopPet;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.desktopPet')}</h1>
        <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
          Qoduck, the desktop companion, floats above your windows and shows what your tasks are doing.
        </p>
      </div>

      {/* On desktop section */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)' }}>{t('s24i.desktopPetSettingsPanel.onDesktop')}</span>
        <div style={cardStyle}>
          <div style={rowStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <img src={qoduckIcon} alt="Qoduck" data-testid="pet-settings-preview" style={{ width: 28, height: 28, objectFit: 'contain' }} />
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 500 }}>{t('s24i.desktopPetSettingsPanel.showFloatingPet')}</div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  Show a transparent always-on-top pet on your desktop and drag it into place.
                </div>
              </div>
            </div>
            <Toggle
              checked={dp.enabled}
              onChange={(v) => {
                void update({ desktopPet: { enabled: v } });
                void window.qoder?.pet?.setEnabled(v);
              }}
            />
          </div>

          <div style={rowStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="settings-icon-box">
                <Sliders size={14} />
              </span>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 500 }}>{t('s24i.desktopPetSettingsPanel.petSize')}</div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  Scale floating companion sprite (50% – 150%)
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)', width: 42, textAlign: 'right' }}>
                {dp.sizePercent}%
              </span>
              <input
                type="range"
                min={50}
                max={150}
                step={10}
                value={dp.sizePercent}
                className="qv-range-hollow"
                style={{
                  width: 140,
                  background: `linear-gradient(to right, var(--accent) ${((dp.sizePercent - 50) / 100) * 100}%, var(--border-default) ${((dp.sizePercent - 50) / 100) * 100}%)`,
                }}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  void update({ desktopPet: { sizePercent: n } });
                  void window.qoder?.pet?.setSize(n);
                }}
              />
            </div>
          </div>

          <div style={lastRowStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="settings-icon-box">
                <MessageSquare size={14} />
              </span>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 500 }}>{t('s24i.desktopPetSettingsPanel.chatBubbleWidth')}</div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  Adjust width of activity and response bubbles near the pet.
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)', width: 52, textAlign: 'right' }}>
                {dp.activityWidth} px
              </span>
              <input
                type="range"
                min={280}
                max={480}
                step={20}
                value={dp.activityWidth}
                className="qv-range-hollow"
                style={{
                  width: 140,
                  background: `linear-gradient(to right, var(--accent) ${((dp.activityWidth - 280) / 200) * 100}%, var(--border-default) ${((dp.activityWidth - 280) / 200) * 100}%)`,
                }}
                data-testid="pet-activity-width"
                onChange={(e) => void update({ desktopPet: { activityWidth: Number(e.target.value) } })}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
