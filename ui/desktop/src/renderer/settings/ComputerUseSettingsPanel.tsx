import React, { useEffect, useState } from 'react';
import { Cpu, Globe, Info, ShieldCheck } from 'lucide-react';
import type { ComputerUseRuntimeStatus } from '../../shared/computerUse';
import type { AppSettings } from '../../shared/settings';
import { Toggle } from '../components/Toggle';
import { useAppStore } from '../store/appStore';
import { cardStyle, lastRowStyle, rowStyle } from './SettingsPrimitives';

export interface ComputerUseSettingsPanelProps {
  settings: AppSettings;
  update: (patch: Record<string, unknown>) => Promise<unknown>;
}

export const ComputerUseSettingsPanel: React.FC<ComputerUseSettingsPanelProps> = ({ settings, update }) => {
  const pushToast = useAppStore((s) => s.pushToast);
  const cu = settings.computerUse;
  const [runtimeStatus, setRuntimeStatus] = useState<ComputerUseRuntimeStatus | null>(null);
  const [pingResult, setPingResult] = useState<string>('');

  useEffect(() => {
    void window.qoder.computerUse
      ?.getStatus()
      .then((res) => setRuntimeStatus(res))
      .catch(() => undefined);
  }, [cu.enabled, cu.browser.connectorEnabled]);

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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>Computer use</h1>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
          Manage computer use capabilities available to local Agents, including browser connections.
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
                      ? 'Browser Playwright MCP bridge enabled.'
                      : 'Browser connector disabled.'}
                  </span>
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
