import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Sliders, MessageSquare, FolderOpen, FileArchive, RefreshCw, PawPrint, Trash2, Check } from 'lucide-react';
import type { AppSettings } from '../../shared/settings';
import type { PetCatalogEntry, PetSheetPayload } from '../../shared/pet';
import { PETDEX_ID_PREFIX } from '../../shared/petdex';
import qoduckIcon from '../../../resources/pet/idle-still-CxxUmdSF.webp';
import { Toggle } from '../components/Toggle';
import { Select } from '../components/ui/Select';
import { confirmDialog } from '../components/ui/ConfirmDialog';
import { useAppStore } from '../store/appStore';
import { cardStyle, lastRowStyle, rowStyle } from './SettingsPrimitives';

const PetdexThumb: React.FC<{ petId: string; alt: string }> = ({ petId, alt }) => {
  const [sheet, setSheet] = useState<PetSheetPayload | null>(null);
  useEffect(() => {
    let alive = true;
    void window.qoder?.pet
      ?.sheet?.(petId)
      .then((res) => {
        if (alive) setSheet(res);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [petId]);
  if (!sheet?.ok || !sheet.dataUrl) {
    return <span style={{ width: 40, height: 44, borderRadius: 8, background: 'var(--bg-app)', display: 'inline-block' }} />;
  }
  const cols = sheet.columns ?? 8;
  const rows = sheet.rows ?? 9;
  const cw = sheet.cellWidth ?? 48;
  const ch = sheet.cellHeight ?? 52;
  const box = 40;
  const scale = Math.min(box / cw, box / ch);
  return (
    <span
      data-testid="petdex-thumb"
      style={{
        width: cw * scale,
        height: ch * scale,
        overflow: 'hidden',
        position: 'relative',
        display: 'inline-block',
        borderRadius: 8,
        background: 'var(--bg-app)',
        flex: 'none',
      }}
    >
      <img
        src={sheet.dataUrl}
        alt={alt}
        draggable={false}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: cols * cw * scale,
          height: rows * ch * scale,
          maxWidth: 'none',
        }}
      />
    </span>
  );
};

export const DesktopPetSettingsPanel: React.FC<{
  settings: AppSettings;
  update: (patch: Record<string, unknown>) => Promise<unknown>;
}> = ({ settings, update }) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const dp = settings.desktopPet;
  const [catalog, setCatalog] = useState<PetCatalogEntry[]>([{ id: 'qoduck', name: 'Qoduck', source: 'builtin' }]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const cat = (await window.qoder?.pet?.catalog?.()) ?? [];
      if (Array.isArray(cat) && cat.length > 0) setCatalog(cat);
    } catch {
      // keep current catalog
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const importPack = async (kind: 'folder' | 'zip') => {
    setBusy(kind);
    setError('');
    try {
      const res = kind === 'folder' ? await window.qoder.pet.importPetdexFolder() : await window.qoder.pet.importPetdexZip();
      if (Array.isArray(res.catalog) && res.catalog.length > 0) setCatalog(res.catalog);
      if (res.ok && res.pet) {
        pushToast(t('s22d.petdex.imported', { name: res.pet.displayName, version: `Petdex v${res.pet.spriteVersionNumber}` }), 'success');
        await refresh();
      } else if (res.error) {
        setError(res.error);
        pushToast(t('s22d.petdex.invalid', { error: res.error }), 'error');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      pushToast(t('s22d.petdex.invalid', { error: msg }), 'error');
    } finally {
      setBusy(null);
    }
  };

  const choosePet = async (id: string) => {
    await update({ desktopPet: { appearance: id } });
    await window.qoder?.pet?.setActivePet?.(id);
  };

  const removePet = async (pet: PetCatalogEntry) => {
    const ok = await confirmDialog({
      title: t('s22d.petdex.removeConfirmTitle'),
      body: t('s22d.petdex.removeConfirm', { name: pet.name }),
      confirmLabel: t('s22d.petdex.remove'),
      danger: true,
    });
    if (!ok) return;
    const res = await window.qoder.pet.removePetdex(pet.id);
    if (Array.isArray(res.catalog) && res.catalog.length > 0) setCatalog(res.catalog);
    if (res.ok) pushToast(t('s22d.petdex.removed', { name: pet.name }), 'success');
    await refresh();
  };

  const installedPets = catalog.filter((c) => c.source === 'petdex');
  const currentId = dp.appearance;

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
              {currentId.startsWith(PETDEX_ID_PREFIX) ? (
                <PetdexThumb petId={currentId} alt={t('s22d.petdex.appearance')} />
              ) : (
                <img src={qoduckIcon} alt="Qoduck" data-testid="pet-settings-preview" style={{ width: 28, height: 28, objectFit: 'contain' }} />
              )}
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
                <PawPrint size={14} />
              </span>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 500 }}>{t('s22d.petdex.appearance')}</div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  {installedPets.length > 0 ? `${installedPets.length} Petdex + Qoduck` : 'Qoduck'}
                </div>
              </div>
            </div>
            <Select
              data-testid="petdex-appearance-select"
              value={currentId}
              style={{ width: 220 }}
              onChange={(e) => void choosePet(e.target.value)}
            >
              {catalog.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.source === 'petdex' ? `${c.name} (Petdex v${c.version ?? 1})` : c.name}
                </option>
              ))}
            </Select>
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

      {/* Petdex packages (S22c-J) */}
      <div data-testid="petdex-section" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)' }}>{t('s22d.petdex.section')}</span>
        <div style={cardStyle}>
          <div style={{ ...rowStyle, alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 500 }}>{t('s22d.petdex.installed')}</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2, maxWidth: 560 }}>{t('s22d.petdex.description')}</div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="qv-btn qv-btn-primary"
                data-testid="petdex-import-folder"
                disabled={busy !== null}
                onClick={() => void importPack('folder')}
              >
                <FolderOpen size={13} />
                <span>{t('s22d.petdex.importFolder')}</span>
              </button>
              <button
                type="button"
                className="qv-btn"
                data-testid="petdex-import-zip"
                disabled={busy !== null}
                onClick={() => void importPack('zip')}
              >
                <FileArchive size={13} />
                <span>{t('s22d.petdex.importZip')}</span>
              </button>
              <button type="button" className="qv-btn" data-testid="petdex-refresh" onClick={() => void refresh()}>
                <RefreshCw size={13} />
                <span>{t('s22d.petdex.refresh')}</span>
              </button>
            </div>
          </div>
          {error && (
            <div
              data-testid="petdex-error"
              role="alert"
              style={{
                margin: '0 16px 12px',
                padding: '8px 10px',
                borderRadius: 8,
                border: '1px solid var(--danger)',
                background: 'var(--danger-dim, rgba(255,77,79,0.12))',
                color: 'var(--danger-soft)',
                fontSize: 12.5,
              }}
            >
              {t('s22d.petdex.invalid', { error })}
            </div>
          )}
          {installedPets.length === 0 ? (
            <div style={{ padding: '4px 16px 16px', fontSize: 12.5, color: 'var(--text-muted)' }} data-testid="petdex-empty">
              {t('s22d.petdex.empty')}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', padding: '0 16px 12px', gap: 8 }}>
              {installedPets.map((pet) => {
                const active = currentId === pet.id;
                const slug = pet.slug ?? pet.id;
                return (
                  <div
                    key={pet.id}
                    data-testid={`petdex-row-${slug}`}
                    data-active={active ? 'true' : 'false'}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '8px 10px',
                      borderRadius: 10,
                      border: `1px solid ${active ? 'var(--accent-border)' : 'var(--border-subtle)'}`,
                      background: active ? 'var(--accent-dim)' : 'var(--bg-app)',
                    }}
                  >
                    <PetdexThumb petId={pet.id} alt={t('s22d.petdex.thumbAlt', { name: pet.name })} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600 }}>{pet.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {t('s22d.petdex.version', { version: pet.version ?? 1 })}
                        {' · '}
                        {t('s22d.petdex.cell', {
                          w: pet.cellWidth ?? 48,
                          h: pet.cellHeight ?? 52,
                          rows: pet.rows ?? (pet.version === 2 ? 11 : 9),
                        })}
                      </div>
                    </div>
                    {active ? (
                      <span className="qv-badge-beta" data-testid={`petdex-active-${slug}`}>
                        <Check size={11} />
                        {t('s22d.petdex.active')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="qv-btn"
                        data-testid={`petdex-use-${slug}`}
                        onClick={() => void choosePet(pet.id)}
                      >
                        {t('s22d.petdex.use')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="qv-btn"
                      data-testid={`petdex-remove-${slug}`}
                      title={t('s22d.petdex.remove')}
                      aria-label={t('s22d.petdex.remove')}
                      style={{ color: 'var(--danger-soft)' }}
                      onClick={() => void removePet(pet)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
