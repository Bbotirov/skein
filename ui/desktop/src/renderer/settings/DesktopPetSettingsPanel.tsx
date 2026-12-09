import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, Sliders, MessageSquare, Bird } from 'lucide-react';
import type { PetCatalogEntry } from '../../shared/pet';
import type { AppSettings } from '../../shared/settings';
import qoduckIcon from '../../../resources/pet/idle-still-CxxUmdSF.webp';
import kleidisIcon from '../../../resources/pet/idle-still-pQaYwoLe.webp';
import { Toggle } from '../components/Toggle';
import { cardStyle, lastRowStyle, rowStyle } from './SettingsPrimitives';

export const DesktopPetSettingsPanel: React.FC<{
  settings: AppSettings;
  update: (patch: Record<string, unknown>) => Promise<unknown>;
}> = ({ settings, update }) => {
  const { t } = useTranslation();
  const dp = settings.desktopPet;
  const [catalog, setCatalog] = useState<PetCatalogEntry[]>([
    { id: 'qoduck', name: 'Qoduck', source: 'builtin' },
    { id: 'kleidisDog', name: 'Kleidis Dog', source: 'builtin' },
  ]);

  const refreshCatalog = useCallback(async () => {
    if (!window.qoder?.pet) return;
    const list = await window.qoder.pet.catalog();
    if (list.length > 0) setCatalog(list);
  }, []);

  useEffect(() => {
    void refreshCatalog();
  }, [refreshCatalog]);

  const previewImg = dp.appearance === 'kleidisDog' ? kleidisIcon : qoduckIcon;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.desktopPet')}</h1>
        <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
          Choose a pet and enable the desktop companion overlay above your desktop windows.
        </p>
      </div>

      {/* Pet appearance section */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)' }}>Pet appearance</span>
          <button
            type="button"
            style={{
              height: 26,
              fontSize: 12,
              color: 'var(--text-muted)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
            onClick={() => void refreshCatalog()}
          >
            <RefreshCw size={12} />
            <span>Refresh list</span>
          </button>
        </div>

        <div style={cardStyle}>
          <div style={lastRowStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <img
                src={previewImg}
                alt={dp.appearance}
                style={{ width: 32, height: 32, objectFit: 'contain', borderRadius: 8 }}
              />
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 500 }}>Current appearance</div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  Built-in Qoduck, Kleidis Dog, and Petdex packs from ~/.qoder-vibe/pets
                </div>
              </div>
            </div>
            <select
              className="qv-select"
              style={{ minWidth: 160 }}
              value={dp.appearance}
              onChange={(e) => {
                const val = e.target.value;
                void update({ desktopPet: { appearance: val } });
                void window.qoder?.pet?.setActivePet(val);
              }}
            >
              {catalog.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* On desktop section */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)' }}>On desktop</span>
        <div style={cardStyle}>
          <div style={rowStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="settings-icon-box">
                <Bird size={14} />
              </span>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 500 }}>Show floating pet</div>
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
                <div style={{ fontSize: 13.5, fontWeight: 500 }}>Pet size</div>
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
                <div style={{ fontSize: 13.5, fontWeight: 500 }}>Chat bubble width</div>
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
                onChange={(e) => void update({ desktopPet: { activityWidth: Number(e.target.value) } })}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Top of screen */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)' }}>Top of screen</span>
        <div style={cardStyle}>
          <div style={{ ...rowStyle, borderBottom: 'none' }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 500 }}>Show Dynamic Island</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
                Dynamic Island currently supports macOS only.
              </div>
            </div>
            <Toggle checked={dp.dynamicIsland} onChange={(v) => void update({ desktopPet: { dynamicIsland: v } })} />
          </div>
        </div>
      </div>
    </div>
  );
};
