import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, Search } from 'lucide-react';
import { ModalShell } from './ui/Modal';
import { DEFAULT_SHORTCUTS, type ShortcutDefinition } from '../settings/VoiceAndAttentionPanels';
import { useAppStore } from '../store/appStore';
import { useSettingsStore } from '../store/settingsStore';

const CATEGORY_ORDER = ['Input', 'Navigation', 'Task', 'System', 'Help'];

export const ShortcutsHelpModal: React.FC = () => {
  const { t } = useTranslation();
  const openModal = useAppStore((s) => s.openModal);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const navigate = useAppStore((s) => s.navigate);
  const overrides = useSettingsStore((s) => s.settings.shortcuts ?? {});
  const [query, setQuery] = useState('');

  const open = openModal === 'shortcutsHelp';

  const labelOf = (item: ShortcutDefinition) => t(`s28.shortcuts.labels.${item.id}`, { defaultValue: item.label });

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = DEFAULT_SHORTCUTS.filter((item) => {
      if (!q) return true;
      const combo = (overrides[item.id] || item.defaultCombo).toLowerCase();
      return (
        t(`s28.shortcuts.labels.${item.id}`, { defaultValue: item.label }).toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        combo.includes(q)
      );
    });
    const map = new Map<string, ShortcutDefinition[]>();
    for (const item of filtered) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return CATEGORY_ORDER.filter((cat) => map.has(cat)).map((cat) => ({
      category: cat,
      items: map.get(cat)!,
    }));
  }, [query, overrides, t]);

  if (!open) return null;

  const close = () => {
    setQuery('');
    setOpenModal('none');
  };

  return (
    <ModalShell
      className="modal-card"
      testId="shortcuts-help-modal"
      label={t('shortcutsHelp.title')}
      onClose={close}
    >
      <div
        style={{
          padding: '14px 18px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Keyboard size={16} style={{ color: 'var(--accent)' }} />
          <span style={{ fontSize: 15, fontWeight: 600 }}>{t('shortcutsHelp.title')}</span>
        </div>
        <button
          type="button"
          data-testid="shortcuts-help-customize"
          className="qv-btn"
          style={{ height: 28, fontSize: 12 }}
          onClick={() => {
            close();
            navigate('settings', { settingsTab: 'keyboardShortcuts' });
          }}
        >
          {t('shortcutsHelp.customize')}
        </button>
      </div>

      <div style={{ padding: '10px 18px', borderBottom: '1px solid var(--border-subtle)' }}>
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <Search size={13} style={{ position: 'absolute', left: 10, color: 'var(--text-muted)' }} />
          <input
            autoFocus
            data-testid="shortcuts-help-search"
            className="qv-input"
            style={{ width: '100%', paddingLeft: 30 }}
            placeholder={t('shortcutsHelp.searchPlaceholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <div style={{ maxHeight: 420, overflowY: 'auto', padding: '12px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {grouped.length === 0 ? (
          <div style={{ padding: 20, textAlign: 'center', fontSize: 12.5, color: 'var(--text-muted)' }}>
            {t('shortcutsHelp.empty')}
          </div>
        ) : (
          grouped.map((group) => (
            <div key={group.category} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  color: 'var(--text-faint)',
                }}
              >
                {t(`shortcutsHelp.categories.${group.category}`, { defaultValue: group.category })}
              </div>
              <div
                style={{
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 10,
                  background: 'var(--bg-app)',
                  overflow: 'hidden',
                }}
              >
                {group.items.map((item, idx) => {
                  const combo = overrides[item.id] || item.defaultCombo;
                  return (
                    <div
                      key={item.id}
                      data-testid="shortcuts-help-row"
                      data-shortcut-id={item.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        padding: '8px 12px',
                        borderBottom: idx === group.items.length - 1 ? 'none' : '1px solid var(--border-subtle)',
                      }}
                    >
                      <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{labelOf(item)}</span>
                      <kbd className="palette-kbd">{combo}</kbd>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      <div
        style={{
          padding: '8px 18px',
          borderTop: '1px solid var(--border-subtle)',
          fontSize: 11.5,
          color: 'var(--text-faint)',
        }}
      >
        {t('shortcutsHelp.footer')}
      </div>
    </ModalShell>
  );
};
