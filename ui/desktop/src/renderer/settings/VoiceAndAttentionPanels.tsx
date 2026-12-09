import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Archive, Bell, Keyboard, Mic, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { Toggle } from '../components/Toggle';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { cardStyle, ExpanderCard, sectionTitleStyle, SettingRow, type SettingsPanelProps } from './SettingsPrimitives';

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
          <SettingRow title="Enable My Attention" desc="Collect tasks awaiting user decisions, permissions, or review">
            <Toggle checked={ma.enabled} onChange={(v) => void update({ myAttention: { enabled: v } })} />
          </SettingRow>
          <SettingRow title="In-app notifications" desc="Display live attention banners inside the workbench">
            <Toggle
              checked={ma.inAppNotifications}
              onChange={(v) => void update({ myAttention: { inAppNotifications: v } })}
            />
          </SettingRow>
          <SettingRow title="Show unread badge" desc="Highlight waiting count in sidebar navigation">
            <Toggle checked={ma.showBadge} onChange={(v) => void update({ myAttention: { showBadge: v } })} />
          </SettingRow>
          <SettingRow title="My tasks section" desc="Group actionable tasks that require your response">
            <Toggle checked={ma.myTasks} onChange={(v) => void update({ myAttention: { myTasks: v } })} />
          </SettingRow>
          <SettingRow title="My notifications stream" desc="Track background completions and agent alerts" last>
            <Toggle
              checked={ma.myNotifications}
              onChange={(v) => void update({ myAttention: { myNotifications: v } })}
            />
          </SettingRow>
        </div>
      </div>

      <div>
        <div style={sectionTitleStyle}>Local history</div>
        <div style={cardStyle}>
          <SettingRow
            title="Session storage overview"
            desc={`Active sessions: ${activeCount} • Archived sessions: ${archivedCount}`}
          >
            <button type="button" className="qv-btn" onClick={() => setSettingsTab('archived')}>
              <Archive size={14} /> View archived ({archivedCount})
            </button>
          </SettingRow>
          <SettingRow
            title="Clear archived history"
            desc="Remove archived task entries from local workspace list"
            last
          >
            <button
              type="button"
              className="qv-btn"
              disabled={archivedCount === 0}
              onClick={() => {
                clearArchivedTasks();
                pushToast('Archived tasks cleared', 'info');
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

export const VoiceSettingsPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const v = settings.voice;
  const [hotwordDraft, setHotwordDraft] = useState('');
  const [audioInputs, setAudioInputs] = useState<Array<{ deviceId: string; label: string }>>([]);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    void navigator.mediaDevices
      .enumerateDevices()
      .then((devices) => {
        const mics = devices
          .filter((d) => d.kind === 'audioinput')
          .map((d, idx) => ({
            deviceId: d.deviceId || `mic-${idx}`,
            label: d.label || `Microphone ${idx + 1}`,
          }));
        setAudioInputs(mics);
      })
      .catch(() => undefined);
  }, []);

  const addHotword = (): void => {
    const clean = hotwordDraft.trim();
    if (!clean) return;
    if (v.hotwords.includes(clean)) {
      pushToast('Hotword already exists', 'info');
      return;
    }
    void update({ voice: { hotwords: [...v.hotwords, clean] } });
    setHotwordDraft('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.voice')}</h1>
        <p style={{ margin: '6px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
          Configure voice input and Live Voice in one place. Low-risk preferences are saved immediately.
        </p>
      </div>

      <div>
        <div style={sectionTitleStyle}>General</div>
        <div style={cardStyle}>
          <SettingRow title="Input device" desc="Choose the microphone for voice input, or follow the current system device automatically." last>
            <select
              className="qv-select"
              value={v.inputDevice}
              onChange={(e) => void update({ voice: { inputDevice: e.target.value } })}
            >
              <option value="auto">Automatic</option>
              {audioInputs.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
          </SettingRow>
        </div>
      </div>

      <div>
        <div style={sectionTitleStyle}>Voice input</div>
        <div style={cardStyle}>
          <SettingRow title="Enable voice input" desc="Allow microphone push-to-talk dictation in composer">
            <Toggle
              checked={v.inputEnabled}
              onChange={(val) => void update({ voice: { inputEnabled: val } })}
            />
          </SettingRow>

          <SettingRow title="Recognition polish" desc="Normalize punctuation, casing, and filler pauses">
            <Toggle
              checked={v.recognitionPolish}
              onChange={(val) => void update({ voice: { recognitionPolish: val } })}
            />
          </SettingRow>

          <SettingRow title="Voiceprint recognition" desc="Filter background speakers during transcription">
            <Toggle
              checked={v.voiceprintRecognition}
              onChange={(val) => void update({ voice: { voiceprintRecognition: val } })}
            />
          </SettingRow>

          <SettingRow title="Send automatically" desc="Submit prompt immediately when voice capture ends">
            <Toggle
              checked={v.sendAutomatically}
              onChange={(val) => void update({ voice: { sendAutomatically: val } })}
            />
          </SettingRow>

          <div style={{ padding: '14px 18px' }}>
            <div style={{ fontSize: 13.5, fontWeight: 500, marginBottom: 4 }}>Custom hotwords</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
              Boost domain terms, filenames, or technical acronyms during speech recognition
            </div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
              <input
                className="qv-input"
                style={{ flex: 1 }}
                placeholder="Add hotword (e.g. Qoduck, Electron, TypeScript)..."
                value={hotwordDraft}
                onChange={(e) => setHotwordDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addHotword();
                  }
                }}
              />
              <button type="button" className="qv-btn" onClick={addHotword}>
                <Plus size={14} /> Add
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {v.hotwords.length === 0 ? (
                <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>No custom hotwords configured</span>
              ) : (
                v.hotwords.map((word) => (
                  <span
                    key={word}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '4px 10px',
                      borderRadius: 999,
                      background: 'var(--bg-app)',
                      border: '1px solid var(--border-default)',
                      fontSize: 12,
                    }}
                  >
                    <Mic size={11} />
                    <span>{word}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${word}`}
                      onClick={() =>
                        void update({ voice: { hotwords: v.hotwords.filter((w) => w !== word) } })
                      }
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-muted)',
                        cursor: 'pointer',
                        padding: 0,
                        display: 'inline-flex',
                      }}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      <div>
        <div style={sectionTitleStyle}>Records &amp; Live Voice</div>
        <div style={cardStyle}>
          <ExpanderCard
            title="Voice records"
            desc="Local audio transcript history retention"
            summary={`Max ${v.records.limit}`}
          >
            <SettingRow title="Maximum stored records" desc="Oldest voice snippets rotate beyond this cap" last>
              <input
                type="number"
                min={5}
                max={500}
                className="qv-input"
                style={{ width: 84 }}
                value={v.records.limit}
                onChange={(e) =>
                  void update({
                    voice: { records: { limit: Math.max(5, Number(e.target.value) || 50) } },
                  })
                }
              />
            </SettingRow>
          </ExpanderCard>

          <ExpanderCard
            title="Live Voice"
            desc="Conversational speech synthesis & context sharing"
            summary={`${v.live.voice} • ${v.live.rate}`}
            defaultOpen
          >
            <SettingRow title="Assistant voice preset" desc="TTS narrator voice used for Live Voice">
              <select
                className="qv-select"
                value={v.live.voice}
                onChange={(e) => void update({ voice: { live: { voice: e.target.value } } })}
              >
                <option value="amy">Amy (Warm)</option>
                <option value="nova">Nova (Crisp)</option>
                <option value="alloy">Alloy (Balanced)</option>
                <option value="echo">Echo (Deep)</option>
              </select>
            </SettingRow>
            <SettingRow title="Speaking rate" desc="Playback tempo for spoken replies">
              <select
                className="qv-select"
                value={v.live.rate}
                onChange={(e) => void update({ voice: { live: { rate: e.target.value } } })}
              >
                <option value="slow">Slow</option>
                <option value="normal">Normal</option>
                <option value="fast">Fast</option>
              </select>
            </SettingRow>
            <SettingRow title="Live voiceprint isolation" desc="Ignore ambient speech during active sessions">
              <Toggle
                checked={v.live.voiceprintRecognition}
                onChange={(val) =>
                  void update({ voice: { live: { voiceprintRecognition: val } } })
                }
              />
            </SettingRow>
            <SettingRow title="Screen context awareness" desc="Include active workspace hint in live voice turns" last>
              <Toggle
                checked={v.live.screenContext}
                onChange={(val) => void update({ voice: { live: { screenContext: val } } })}
              />
            </SettingRow>
          </ExpanderCard>

          <ExpanderCard
            title="Recording Notes"
            desc="Duration cap for standalone voice memos"
            summary={`${v.recordingNotes.limitMin} min`}
            last
          >
            <SettingRow title="Max recording length (minutes)" desc="Automatic stop threshold per recording note" last>
              <input
                type="number"
                min={1}
                max={120}
                className="qv-input"
                style={{ width: 84 }}
                value={v.recordingNotes.limitMin}
                onChange={(e) =>
                  void update({
                    voice: {
                      recordingNotes: { limitMin: Math.max(1, Number(e.target.value) || 5) },
                    },
                  })
                }
              />
            </SettingRow>
          </ExpanderCard>
        </div>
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
  { id: 'nav.settings', category: 'Navigation', label: 'Open Settings', defaultCombo: 'Ctrl+,', editable: true },
  { id: 'nav.back', category: 'Navigation', label: 'Navigate back', defaultCombo: 'Ctrl+[', editable: true },
  { id: 'nav.forward', category: 'Navigation', label: 'Navigate forward', defaultCombo: 'Ctrl+]', editable: true },
  { id: 'nav.cycleView', category: 'Navigation', label: 'Switch to next Dock destination', defaultCombo: 'Ctrl+Tab', editable: true },
  { id: 'nav.sidebar', category: 'Navigation', label: 'Toggle left sidebar', defaultCombo: 'Ctrl+B', editable: true },
  { id: 'nav.rightDock', category: 'Navigation', label: 'Toggle right panel', defaultCombo: 'Ctrl+Alt+B', editable: true },
  { id: 'task.new', category: 'Task', label: 'New task', defaultCombo: 'Ctrl+N', editable: true },
  { id: 'task.newWindow', category: 'Task', label: 'New window', defaultCombo: 'Ctrl+Shift+N', editable: true },
  { id: 'task.switchModel', category: 'Task', label: 'Switch model / Effort', defaultCombo: 'Ctrl+/', editable: true },
  { id: 'task.search', category: 'Task', label: 'Global search', defaultCombo: 'Ctrl+Shift+F', editable: true },
  { id: 'task.planMode', category: 'Task', label: 'Toggle plan mode', defaultCombo: 'Shift+Tab', editable: true },
  { id: 'voice.toggle', category: 'Voice', label: 'Start/stop voice input', defaultCombo: 'Ctrl+Shift+V', editable: true },
  { id: 'system.feedback', category: 'System', label: 'Send feedback', defaultCombo: 'Ctrl+Alt+F', editable: true },
  { id: 'system.quickNote', category: 'System', label: 'Open Quick Note', defaultCombo: 'Ctrl+9', editable: true },
  { id: 'system.appshot', category: 'System', label: 'AppShot capture', defaultCombo: 'Shift+Shift', editable: false },
  { id: 'system.close', category: 'System', label: 'Close window', defaultCombo: 'Ctrl+W', editable: true },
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
    pushToast(`Shortcut "${item.label}" set to ${combo}`, 'info');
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
              pushToast('All keyboard shortcuts restored to defaults', 'info');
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
          placeholder="Search shortcuts by command or key combo..."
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
            color: '#fca5a5',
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
