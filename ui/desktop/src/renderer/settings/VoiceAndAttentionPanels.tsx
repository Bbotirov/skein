import { confirmDialog } from '../components/ui/ConfirmDialog';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Archive, Bell, Keyboard, RotateCcw, Search, Trash2 } from 'lucide-react';
import { Toggle } from '../components/Toggle';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { cardStyle, sectionTitleStyle, SettingRow, type SettingsPanelProps } from './SettingsPrimitives';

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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.myAttention')}</h1>

      <div>
        <div style={sectionTitleStyle}>Attention filters &amp; notifications</div>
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
        <div style={sectionTitleStyle}>{t('s24i.voiceAndAttentionPanels.localHistory')}</div>
        <div style={cardStyle}>
          <SettingRow
            title={t('s24i.voiceAndAttentionPanels.sessionStorageOverview')}
            desc={`Active sessions: ${activeCount} • Archived sessions: ${archivedCount}`}
          >
            <button type="button" className="qv-btn" onClick={() => setSettingsTab('archived')}>
              <Archive size={14} /> View archived ({archivedCount})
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
              <Trash2 size={14} /> {t('common.clearAll')}
            </button>
          </SettingRow>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-muted)' }}>
        <Bell size={13} />
        <span>Attention signals stay local — no cloud push relay is active.</span>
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
  { id: 'tools.browser', category: 'Navigation', label: 'Toggle Built-in browser', defaultCombo: 'Ctrl+Shift+B', editable: true },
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
      setConflictError('Include Ctrl, Alt, or Shift (or use F1–F12). Press Esc to cancel.');
      return;
    }
    const conflicting = DEFAULT_SHORTCUTS.find((other) => {
      if (other.id === item.id) return false;
      const otherCombo = overrides[other.id] || other.defaultCombo;
      return otherCombo.toLowerCase() === combo.toLowerCase();
    });
    if (conflicting) {
      setConflictError(`Conflict: ${combo} is already assigned to "${conflicting.label}"`);
      return;
    }

    setConflictError(null);
    setRecordingId(null);
    void update({ shortcuts: { [item.id]: combo } });
    pushToast(t('s24i.misc.shortcutSet', { label: item.label, combo }), 'info');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.keyboardShortcuts')}</h1>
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
            <RotateCcw size={13} /> Reset all
          </button>
        )}
      </div>

      <div style={{ position: 'relative' }}>
        <Search
          size={14}
          style={{
            position: 'absolute',
            left: 11,
            top: '50%',
            transform: 'translateY(-50%)',
            color: 'var(--text-muted)',
          }}
        />
        <input
          className="qv-input"
          style={{ width: '100%', paddingLeft: 32 }}
          placeholder={t('s24i.voiceAndAttentionPanels.searchShortcutsByCommandOr')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {conflictError && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 10,
            border: '1px solid rgba(248, 113, 113, 0.45)',
            background: 'rgba(248, 113, 113, 0.1)',
            color: 'var(--danger-soft)',
            fontSize: 12.5,
          }}
        >
          {conflictError}
        </div>
      )}

      <div style={cardStyle}>
        {filtered.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
            No matching keyboard shortcuts
          </div>
        ) : (
          filtered.map((item, idx) => {
            const activeCombo = overrides[item.id] || item.defaultCombo;
            const isCustomized = activeCombo !== item.defaultCombo;
            const isRecording = recordingId === item.id;
            return (
              <SettingRow
                key={item.id}
                title={item.label}
                desc={item.category}
                last={idx === filtered.length - 1}
              >
                {isRecording ? (
                  <button
                    type="button"
                    autoFocus
                    className="qv-btn qv-btn-accent"
                    onKeyDown={(e) => handleRecordKey(e, item)}
                    onBlur={() => setRecordingId(null)}
                  >
                    <Keyboard size={13} /> Press shortcut keys… (Esc)
                  </button>
                ) : (
                  <>
                    <code
                      style={{
                        padding: '3px 8px',
                        borderRadius: 6,
                        background: 'var(--bg-app)',
                        border: isCustomized
                          ? '1px solid var(--accent)'
                          : '1px solid var(--border-default)',
                        fontFamily: 'var(--font-mono)',
                        fontSize: 12,
                      }}
                    >
                      {activeCombo}
                    </code>
                    {item.editable && (
                      <button
                        type="button"
                        className="qv-btn"
                        style={{ height: 26, fontSize: 11.5 }}
                        onClick={() => {
                          setConflictError(null);
                          setRecordingId(item.id);
                        }}
                      >
                        Edit
                      </button>
                    )}
                    {item.editable && isCustomized && (
                      <button
                        type="button"
                        className="qv-btn"
                        style={{ height: 26, fontSize: 11.5 }}
                        onClick={() => void update({ shortcuts: { [item.id]: item.defaultCombo } })}
                      >
                        Reset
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
