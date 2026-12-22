import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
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
      className="modal-card keys-card"
      testId="shortcuts-help-modal"
      label={t('shortcutsHelp.title')}
      onClose={close}
    >
      <div className="keys-head">
        <h2>{t('shortcutsHelp.title')}</h2>
        <input
          autoFocus
          data-testid="shortcuts-help-search"
          className="qv-input"
          aria-label={t('shortcutsHelp.searchPlaceholder')}
          placeholder={t('shortcutsHelp.searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button
          type="button"
          data-testid="shortcuts-help-customize"
          className="qv-btn"
          onClick={() => {
            close();
            navigate('settings', { settingsTab: 'keyboardShortcuts' });
          }}
        >
          {t('shortcutsHelp.customize')}
        </button>
      </div>

      <div className="keys-body">
        {grouped.length === 0 ? (
          <div className="keys-empty">{t('shortcutsHelp.empty')}</div>
        ) : (
          grouped.map((group) => (
            <section key={group.category} className="keys-group">
              <h3>{t(`shortcutsHelp.categories.${group.category}`, { defaultValue: group.category })}</h3>
              {group.items.map((item) => (
                <div key={item.id} className="keys-row" data-testid="shortcuts-help-row" data-shortcut-id={item.id}>
                  <span>{labelOf(item)}</span>
                  <kbd className="palette-kbd">{overrides[item.id] || item.defaultCombo}</kbd>
                </div>
              ))}
            </section>
          ))
        )}
      </div>

      <div className="keys-foot">{t('shortcutsHelp.footer')}</div>
    </ModalShell>
  );
};
