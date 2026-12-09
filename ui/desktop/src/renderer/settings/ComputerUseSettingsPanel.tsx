import React, { useEffect, useState } from 'react';
import { Camera, Cpu, ExternalLink, Globe, Info, ShieldCheck } from 'lucide-react';
import type { ComputerUseRuntimeStatus } from '../../shared/computerUse';
import type { AppSettings } from '../../shared/settings';
import { Toggle } from '../components/Toggle';
import { useAppStore } from '../store/appStore';
import { cardStyle, lastRowStyle, rowStyle } from './SettingsPrimitives';

interface KeyDef {
  label: string;
  flex?: number;
  highlightFor?: 'shiftShift' | 'ctrlCtrl' | 'altAlt';
}

const KEYBOARD_ROWS: KeyDef[][] = [
  [
    { label: 'esc', flex: 1 },
    { label: 'F1', flex: 1 },
    { label: 'F2', flex: 1 },
    { label: 'F3', flex: 1 },
    { label: 'F4', flex: 1 },
    { label: 'F5', flex: 1 },
    { label: 'F6', flex: 1 },
    { label: 'F7', flex: 1 },
    { label: 'F8', flex: 1 },
    { label: 'F9', flex: 1 },
    { label: 'F10', flex: 1 },
    { label: 'F11', flex: 1 },
    { label: 'F12', flex: 1 },
    { label: 'prt sc', flex: 1.2 },
  ],
  [
    { label: '`', flex: 1 },
    { label: '1', flex: 1 },
    { label: '2', flex: 1 },
    { label: '3', flex: 1 },
    { label: '4', flex: 1 },
    { label: '5', flex: 1 },
    { label: '6', flex: 1 },
    { label: '7', flex: 1 },
    { label: '8', flex: 1 },
    { label: '9', flex: 1 },
    { label: '0', flex: 1 },
    { label: '-', flex: 1 },
    { label: '=', flex: 1 },
    { label: 'backspace', flex: 2.1 },
  ],
  [
    { label: 'tab', flex: 1.55 },
    { label: 'Q', flex: 1 },
    { label: 'W', flex: 1 },
    { label: 'E', flex: 1 },
    { label: 'R', flex: 1 },
    { label: 'T', flex: 1 },
    { label: 'Y', flex: 1 },
    { label: 'U', flex: 1 },
    { label: 'I', flex: 1 },
    { label: 'O', flex: 1 },
    { label: 'P', flex: 1 },
    { label: '[', flex: 1 },
    { label: ']', flex: 1 },
    { label: '\\', flex: 1.55 },
  ],
  [
    { label: 'caps lock', flex: 1.85 },
    { label: 'A', flex: 1 },
    { label: 'S', flex: 1 },
    { label: 'D', flex: 1 },
    { label: 'F', flex: 1 },
    { label: 'G', flex: 1 },
    { label: 'H', flex: 1 },
    { label: 'J', flex: 1 },
    { label: 'K', flex: 1 },
    { label: 'L', flex: 1 },
    { label: ';', flex: 1 },
    { label: "'", flex: 1 },
    { label: 'enter', flex: 2.25 },
  ],
  [
    { label: 'shift', flex: 2.35, highlightFor: 'shiftShift' },
    { label: 'Z', flex: 1 },
    { label: 'X', flex: 1 },
    { label: 'C', flex: 1 },
    { label: 'V', flex: 1 },
    { label: 'B', flex: 1 },
    { label: 'N', flex: 1 },
    { label: 'M', flex: 1 },
    { label: ',', flex: 1 },
    { label: '.', flex: 1 },
    { label: '/', flex: 1 },
    { label: 'shift', flex: 2.75, highlightFor: 'shiftShift' },
  ],
  [
    { label: 'ctrl', flex: 1.35, highlightFor: 'ctrlCtrl' },
    { label: 'win', flex: 1.1 },
    { label: 'alt', flex: 1.25, highlightFor: 'altAlt' },
    { label: '', flex: 6.2 },
    { label: 'alt', flex: 1.25, highlightFor: 'altAlt' },
    { label: 'win', flex: 1.1 },
    { label: 'ctrl', flex: 1.35, highlightFor: 'ctrlCtrl' },
    { label: '← ↑ ↓ →', flex: 2.4 },
  ],
];

const SHORTCUT_LABEL_MAP: Record<'shiftShift' | 'ctrlCtrl' | 'altAlt', string> = {
  shiftShift: 'Shift + Shift',
  ctrlCtrl: 'Ctrl + Ctrl',
  altAlt: 'Alt + Alt',
};

export interface ComputerUseSettingsPanelProps {
  settings: AppSettings;
  update: (patch: Record<string, unknown>) => Promise<unknown>;
}

export const ComputerUseSettingsPanel: React.FC<ComputerUseSettingsPanelProps> = ({ settings, update }) => {
  const pushToast = useAppStore((s) => s.pushToast);
  const cu = settings.computerUse;
  const [runtimeStatus, setRuntimeStatus] = useState<ComputerUseRuntimeStatus | null>(null);
  const [pingResult, setPingResult] = useState<string>('');
  const [capturing, setCapturing] = useState(false);

  useEffect(() => {
    void window.qoder.computerUse
      ?.getStatus()
      .then((res) => setRuntimeStatus(res))
      .catch(() => undefined);
  }, [cu.enabled, cu.appshot.shortcut, cu.appshot.enabled, cu.browser.connectorEnabled]);

  const handleCheckHelper = async () => {
    try {
      const pong = await window.qoder.computerUse.ping();
      const status = await window.qoder.computerUse.getStatus();
      setRuntimeStatus(status);
      setPingResult(`Helper v${pong.version} online (DPI aware: ${pong.dpiAware ? 'yes' : 'no'})`);
      pushToast(`Computer Use helper v${pong.version} ready`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setPingResult(`Unavailable: ${msg}`);
      pushToast(`Computer Use helper error: ${msg}`, 'error');
    }
  };

  const handleManualAppShot = async () => {
    setCapturing(true);
    try {
      await window.qoder.computerUse.captureAppShot({ allowSelf: true, emitEvent: true });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>Computer use</h1>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
          Manage computer use capabilities available to local Agents, including foreground app capture and browser connections.
        </div>
      </div>

      {/* Browser section */}
      <div>
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>Browser</div>
        <div style={cardStyle}>
          <div style={lastRowStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
              <div
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 8,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-subtle)',
                  display: 'grid',
                  placeItems: 'center',
                  color: 'var(--text-secondary)',
                  flexShrink: 0,
                }}
              >
                <Globe size={16} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--text-primary)' }}>Google Chrome</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span>
                    {cu.browser.connectorEnabled
                      ? '1 browser profile bridge armed.'
                      : '0 browser instances connected.'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      pushToast('Chrome connector extension ID: oknkojfamnpljdfpinkhbibicojelkoj (Manifest V3 bridge)')
                    }
                    style={{
                      color: 'var(--accent)',
                      fontSize: 12,
                      fontWeight: 500,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                  >
                    <span>Install browser extension</span>
                    <ExternalLink size={11} />
                  </button>
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
              <span
                title="Local Chrome extension native-messaging bridge"
                style={{ color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center' }}
              >
                <Info size={14} />
              </span>
              <Toggle
                checked={cu.browser.connectorEnabled}
                onChange={(v) => void update({ computerUse: { browser: { connectorEnabled: v } } })}
              />
            </div>
          </div>
        </div>
      </div>

      {/* AppShot section */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <div style={{ fontSize: 13.5, fontWeight: 600 }}>AppShot</div>
          <button
            type="button"
            className="qv-btn"
            disabled={capturing}
            onClick={() => void handleManualAppShot()}
            style={{ height: 28, fontSize: 12 }}
          >
            <Camera size={13} />
            <span>{capturing ? 'Capturing…' : 'Capture AppShot now'}</span>
          </button>
        </div>

        {/* Keyboard visual card matching 11-settings-computer-use.png */}
        <div
          style={{
            borderRadius: 12,
            border: '1px solid var(--border-subtle)',
            background:
              'radial-gradient(circle at 22% 20%, rgba(73, 98, 72, 0.32), transparent 55%), radial-gradient(circle at 80% 80%, rgba(92, 114, 78, 0.25), transparent 52%), linear-gradient(135deg, #1a2119 0%, #232b21 50%, #191f18 100%)',
            padding: '18px 24px',
            marginBottom: 10,
            display: 'flex',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 440,
              borderRadius: 12,
              background: 'rgba(18, 19, 17, 0.9)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              padding: 8,
              boxShadow: '0 10px 28px rgba(0,0,0,0.45)',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            {KEYBOARD_ROWS.map((row, rIdx) => (
              <div key={rIdx} style={{ display: 'flex', gap: 4 }}>
                {row.map((key, kIdx) => {
                  const highlighted = key.highlightFor === cu.appshot.shortcut;
                  return (
                    <div
                      key={`${rIdx}-${kIdx}`}
                      style={{
                        flex: key.flex ?? 1,
                        height: rIdx === 0 ? 18 : 22,
                        borderRadius: 4,
                        background: highlighted
                          ? 'rgba(230, 206, 106, 0.22)'
                          : 'rgba(255, 255, 255, 0.045)',
                        border: highlighted
                          ? '1px solid var(--accent)'
                          : '1px solid rgba(255, 255, 255, 0.07)',
                        color: highlighted ? 'var(--accent)' : 'rgba(242, 241, 232, 0.5)',
                        fontSize: 8.5,
                        fontWeight: highlighted ? 600 : 400,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        letterSpacing: '0.02em',
                        userSelect: 'none',
                      }}
                    >
                      {key.label}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        <div style={cardStyle}>
          <div style={rowStyle}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--text-primary)' }}>Global shortcut</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                When another app is in front, hold {SHORTCUT_LABEL_MAP[cu.appshot.shortcut]} together to add its foreground window screenshot and accessibility text to the current task.
              </div>
            </div>
            <div style={{ flexShrink: 0 }}>
              <select
                className="qv-select"
                value={cu.appshot.shortcut}
                onChange={(e) => void update({ computerUse: { appshot: { shortcut: e.target.value } } })}
              >
                <option value="shiftShift">Shift + Shift</option>
                <option value="ctrlCtrl">Ctrl + Ctrl</option>
                <option value="altAlt">Alt + Alt</option>
              </select>
            </div>
          </div>
          <div style={lastRowStyle}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--text-primary)' }}>Enable AppShot background listener</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                Listen globally without low-level keyboard hooks (fallback shortcut: Ctrl+Shift+Alt+S).
              </div>
            </div>
            <Toggle
              checked={cu.appshot.enabled}
              onChange={(v) => void update({ computerUse: { appshot: { enabled: v } } })}
            />
          </div>
        </div>
      </div>

      {/* Computer Use section */}
      <div>
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>Computer Use</div>
        <div style={cardStyle}>
          <div style={rowStyle}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--text-primary)' }}>Enable Computer Use</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                Allow Qoder to inspect and operate desktop apps via PrintWindow/WGC, UI Automation, and SendInput.
              </div>
            </div>
            <Toggle checked={cu.enabled} onChange={(v) => void update({ computerUse: { enabled: v } })} />
          </div>

          <div style={lastRowStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <Cpu size={15} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span>Windows native helper</span>
                  <span
                    style={{
                      fontSize: 11,
                      padding: '1px 7px',
                      borderRadius: 999,
                      background: runtimeStatus?.helperAvailable ? 'var(--ok-dim)' : 'var(--danger-dim)',
                      color: runtimeStatus?.helperAvailable ? 'var(--ok)' : 'var(--danger-soft)',
                    }}
                  >
                    {runtimeStatus?.helperAvailable ? 'Ready' : 'Missing'}
                  </span>
                  <span
                    style={{
                      fontSize: 11,
                      padding: '1px 7px',
                      borderRadius: 999,
                      background: 'var(--accent-dim)',
                      color: 'var(--accent)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <ShieldCheck size={11} /> Deny-list &amp; Always-Confirm active
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  {pingResult || runtimeStatus?.helperPath || 'resources/computer-use/computer-use-helper.exe'}
                </div>
              </div>
            </div>
            <button type="button" className="qv-btn" onClick={() => void handleCheckHelper()} style={{ flexShrink: 0 }}>
              Check helper
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
