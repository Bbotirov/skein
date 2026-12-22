import { confirmDialog } from '../components/ui/ConfirmDialog';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Archive, Bell, Keyboard, RotateCcw, Search, Trash2 } from 'lucide-react';
import { Toggle } from '../components/Toggle';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { cardStyle, SettingRow, type SettingsPanelProps } from './SettingsPrimitives';

export const MyAttentionSettingsPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  const tasks = useSessionStore((s) => s.tasks);
  const clearArchivedTasks = useSessionStore((s) => s.clearArchivedTasks);
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);
  const pushToast = useAppStore((s) => s.pushToast);

  const ma = settings.myAttention;
  const activeCount = tasks.filter((x) => !x.archived).length;
  const archivedCount = tasks.filter((x) => x.archived).length;

  return (
    <div className="s28-settings-page">
      <h1 className="s28-settings-h1">{t('settings.pages.myAttention')}</h1>

      <div>
        <div className="s28-section-heading">{t('s28.attentionSettings.filtersTitle')}</div>
        <div style={cardStyle}>
          <SettingRow title={t('s24i.voiceAndAttentionPanels.enableMyAttention')} desc={t('s24i.voiceAndAttentionPanels.collectTasksAwaitingUserDecisions')}>
            <Toggle checked={ma.enabled} onChange={(v) => void update({ myAttention: { enabled: v } })} />
          </SettingRow>
          <SettingRow title={t('s24i.voiceAndAttentionPanels.inAppNotifications')} desc={t('s24i.voiceAndAttentionPanels.displayLiveAttentionBannersInside')}>
            <Toggle
              checked={ma.inAppNotifications}
              onChange={(v) => void update({ myAttention: { inAppNotifications: v } })}
            />
          </SettingRow>
          <SettingRow title={t('s24i.voiceAndAttentionPanels.showUnreadBadge')} desc={t('s24i.voiceAndAttentionPanels.highlightWaitingCountInSidebar')}>
            <Toggle checked={ma.showBadge} onChange={(v) => void update({ myAttention: { showBadge: v } })} />
          </SettingRow>
          <SettingRow title={t('s24i.voiceAndAttentionPanels.myTasksSection')} desc={t('s24i.voiceAndAttentionPanels.groupActionableTasksThatRequire')}>
            <Toggle checked={ma.myTasks} onChange={(v) => void update({ myAttention: { myTasks: v } })} />
          </SettingRow>
          <SettingRow title={t('s24i.voiceAndAttentionPanels.myNotificationsStream')} desc={t('s24i.voiceAndAttentionPanels.trackBackgroundCompletionsAndAgent')} last>
            <Toggle
              checked={ma.myNotifications}
              onChange={(v) => void update({ myAttention: { myNotifications: v } })}
            />
          </SettingRow>
        </div>
      </div>

      <div>
        <div className="s28-section-heading">{t('s24i.voiceAndAttentionPanels.localHistory')}</div>
        <div style={cardStyle}>
          <SettingRow
            title={t('s24i.voiceAndAttentionPanels.sessionStorageOverview')}
            desc={t('s28.attentionSettings.sessionOverview', { active: activeCount, archived: archivedCount })}
          >
            <button type="button" className="qv-btn" onClick={() => setSettingsTab('archived')}>
              <Archive size={14} aria-hidden="true" /> {t('s28.attentionSettings.viewArchived', { count: archivedCount })}
            </button>
          </SettingRow>
          <SettingRow
            title={t('s24i.voiceAndAttentionPanels.clearArchivedHistory')}
            desc={t('s24i.voiceAndAttentionPanels.removeArchivedTaskEntriesFrom')}
            last
          >
            <button
              type="button"
              className="qv-btn"
              disabled={archivedCount === 0}
              onClick={async () => {
                if (!(await confirmDialog({ title: t('s24.confirm.genericTitle'), body: t('common.confirmClearArchived', { count: archivedCount }), confirmLabel: t('s24.confirm.actionDelete'), danger: true }))) return;
                clearArchivedTasks();
                pushToast(t('s24.confirm.archivedCleared'), 'info');
              }}
            >
              <Trash2 size={14} aria-hidden="true" /> {t('common.clearAll')}
            </button>
          </SettingRow>
        </div>
      </div>

      <div className="s28-settings-note">
        <Bell size={13} aria-hidden="true" />
        <span>{t('s28.attentionSettings.localNote')}</span>
      </div>
    </div>
  );
};

export interface ShortcutDefinition {
  id: string;
  category: string;
  label: string;
  defaultCombo: string;
  editable: boolean;
}

export const DEFAULT_SHORTCUTS: ShortcutDefinition[] = [
  { id: 'input.send', category: 'Input', label: 'Send message', defaultCombo: 'Enter', editable: false },
  { id: 'input.focus', category: 'Input', label: 'Focus composer', defaultCombo: 'Ctrl+L', editable: true },
  { id: 'nav.palette', category: 'Navigation', label: 'Command palette (also Ctrl+Shift+P)', defaultCombo: 'Ctrl+K', editable: true },
  { id: 'nav.settings', category: 'Navigation', label: 'Open Settings', defaultCombo: 'Ctrl+,', editable: true },
  { id: 'nav.back', category: 'Navigation', label: 'Navigate back', defaultCombo: 'Ctrl+[', editable: true },
  { id: 'nav.forward', category: 'Navigation', label: 'Navigate forward', defaultCombo: 'Ctrl+]', editable: true },
  { id: 'nav.cycleView', category: 'Navigation', label: 'Switch to next Dock destination', defaultCombo: 'Ctrl+Tab', editable: true },
  { id: 'nav.sidebar', category: 'Navigation', label: 'Toggle left sidebar', defaultCombo: 'Ctrl+B', editable: true },
  { id: 'nav.rightDock', category: 'Navigation', label: 'Toggle right panel', defaultCombo: 'Ctrl+Alt+B', editable: true },
  { id: 'tools.files', category: 'Navigation', label: 'Toggle workspace files', defaultCombo: 'Ctrl+Alt+E', editable: true },
  { id: 'tools.terminal', category: 'Navigation', label: 'Toggle terminal', defaultCombo: 'Ctrl+Shift+J', editable: true },
  { id: 'tools.preview', category: 'Navigation', label: 'Toggle Preview panel', defaultCombo: 'Ctrl+Shift+V', editable: true },
  { id: 'tools.browser', category: 'Navigation', label: 'Toggle Built-in browser', defaultCombo: 'Ctrl+T', editable: true },
  { id: 'task.new', category: 'Task', label: 'New task', defaultCombo: 'Ctrl+N', editable: true },
  { id: 'task.switchModel', category: 'Task', label: 'Switch model / Effort', defaultCombo: 'Ctrl+/', editable: true },
  { id: 'task.search', category: 'Task', label: 'Global search', defaultCombo: 'Ctrl+Shift+F', editable: true },
  { id: 'task.planMode', category: 'Task', label: 'Toggle plan mode', defaultCombo: 'Shift+Tab', editable: true },
  { id: 'task.stop', category: 'Task', label: 'Stop current generation', defaultCombo: 'Ctrl+Shift+X', editable: true },
  { id: 'task.compact', category: 'Task', label: 'Compact context', defaultCombo: 'Ctrl+Shift+K', editable: true },
  { id: 'system.quickNote', category: 'System', label: 'Open Quick Note', defaultCombo: 'Ctrl+9', editable: true },
  { id: 'system.appshot', category: 'System', label: 'AppShot capture', defaultCombo: 'Shift+Shift', editable: false },
  { id: 'system.close', category: 'System', label: 'Close window', defaultCombo: 'Ctrl+W', editable: true },
  { id: 'help.shortcuts', category: 'Help', label: 'Keyboard shortcuts cheat sheet', defaultCombo: '?', editable: false },
];

export function formatShortcutFromEvent(e: React.KeyboardEvent): string | null {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');

  const key = e.key;
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) {
    return null;
  }

  let normalizedKey = key.length === 1 ? key.toUpperCase() : key;
  if (key === ' ') normalizedKey = 'Space';
  if (key === 'ArrowUp') normalizedKey = 'Up';
  if (key === 'ArrowDown') normalizedKey = 'Down';
  if (key === 'ArrowLeft') normalizedKey = 'Left';
  if (key === 'ArrowRight') normalizedKey = 'Right';

  const isFunctionKey = /^F\d{1,2}$/.test(normalizedKey);
  if (!isFunctionKey && parts.length === 0 && normalizedKey !== 'Tab') {
    return null;
  }

  parts.push(normalizedKey);
  return parts.join('+');
}

export const KeyboardShortcutsPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const [query, setQuery] = useState('');
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [conflictError, setConflictError] = useState<string | null>(null);

  const overrides = settings.shortcuts ?? {};
  const filtered = DEFAULT_SHORTCUTS.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const active = overrides[item.id] || item.defaultCombo;
    return (
      item.label.toLowerCase().includes(q) ||
      t(`s28.shortcuts.labels.${item.id}`, { defaultValue: item.label }).toLowerCase().includes(q) ||
      t(`shortcutsHelp.categories.${item.category}`, { defaultValue: item.category }).toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      active.toLowerCase().includes(q)
    );
  });

  const handleRecordKey = (e: React.KeyboardEvent, item: ShortcutDefinition): void => {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') {
      setRecordingId(null);
      setConflictError(null);
      return;
    }
    const combo = formatShortcutFromEvent(e);
    if (!combo) {
      setConflictError(t('s28.shortcuts.needsModifier'));
      return;
    }
    const conflicting = DEFAULT_SHORTCUTS.find((other) => {
      if (other.id === item.id) return false;
      const otherCombo = overrides[other.id] || other.defaultCombo;
      return otherCombo.toLowerCase() === combo.toLowerCase();
    });
    if (conflicting) {
      setConflictError(
        t('s28.shortcuts.conflict', {
          combo,
          label: t(`s28.shortcuts.labels.${conflicting.id}`, { defaultValue: conflicting.label }),
        }),
      );
      return;
    }

    setConflictError(null);
    setRecordingId(null);
    void update({ shortcuts: { [item.id]: combo } });
    pushToast(t('s24i.misc.shortcutSet', { label: item.label, combo }), 'info');
  };

  return (
    <div className="s28-settings-page" data-testid="shortcuts-panel">
      <div className="s28-settings-head">
        <h1 className="s28-settings-h1">{t('s28.shortcuts.title')}</h1>
        {Object.keys(overrides).length > 0 && (
          <button
            type="button"
            className="qv-btn"
            onClick={() => {
              const resetMap: Record<string, string> = {};
              for (const def of DEFAULT_SHORTCUTS) {
                resetMap[def.id] = def.defaultCombo;
              }
              void update({ shortcuts: resetMap });
              pushToast(t('s24i.misc.shortcutsReset'), 'info');
            }}
          >
            <RotateCcw size={13} aria-hidden="true" /> {t('s28.shortcuts.resetAll')}
          </button>
        )}
      </div>

      <div className="s28-search-wrap">
        <Search size={14} className="s28-search-icon" aria-hidden="true" />
        <input
          className="qv-input s28-search-input"
          data-testid="shortcuts-panel-search"
          aria-label={t('s24i.voiceAndAttentionPanels.searchShortcutsByCommandOr')}
          placeholder={t('s24i.voiceAndAttentionPanels.searchShortcutsByCommandOr')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {conflictError && (
        <div className="s28-shortcut-conflict" role="alert">
          {conflictError}
        </div>
      )}

      <div style={cardStyle}>
        {filtered.length === 0 ? (
          <div className="s28-settings-empty">{t('s28.shortcuts.noMatches')}</div>
        ) : (
          filtered.map((item, idx) => {
            const activeCombo = overrides[item.id] || item.defaultCombo;
            const isCustomized = activeCombo !== item.defaultCombo;
            const isRecording = recordingId === item.id;
            const label = t(`s28.shortcuts.labels.${item.id}`, { defaultValue: item.label });
            return (
              <SettingRow
                key={item.id}
                testId={`shortcut-row-${item.id}`}
                title={label}
                desc={t(`shortcutsHelp.categories.${item.category}`, { defaultValue: item.category })}
                last={idx === filtered.length - 1}
              >
                {isRecording ? (
                  <button
                    type="button"
                    autoFocus
                    className="qv-btn qv-btn-accent s28-shortcut-btn"
                    data-testid={`shortcut-record-${item.id}`}
                    onKeyDown={(e) => handleRecordKey(e, item)}
                    onBlur={() => setRecordingId(null)}
                  >
                    <Keyboard size={13} aria-hidden="true" /> {t('s28.shortcuts.recordingPrompt')}
                  </button>
                ) : (
                  <>
                    <code className="s28-shortcut-code" data-customized={isCustomized ? 'true' : undefined}>
                      {activeCombo}
                    </code>
                    {item.editable && (
                      <button
                        type="button"
                        className="qv-btn s28-shortcut-btn"
                        data-testid={`shortcut-record-${item.id}`}
                        onClick={() => {
                          setConflictError(null);
                          setRecordingId(item.id);
                        }}
                      >
                        {t('s28.shortcuts.edit')}
                      </button>
                    )}
                    {item.editable && isCustomized && (
                      <button
                        type="button"
                        className="qv-btn s28-shortcut-btn"
                        data-testid={`shortcut-reset-${item.id}`}
                        onClick={() => void update({ shortcuts: { [item.id]: item.defaultCombo } })}
                      >
                        {t('s28.shortcuts.reset')}
                      </button>
                    )}
                  </>
                )}
              </SettingRow>
            );
          })
        )}
      </div>
    </div>
  );
};
