import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Camera, Cpu, Globe, Info, ShieldCheck } from 'lucide-react';
import type { ComputerUseRuntimeStatus } from '../../shared/computerUse';
import { effectiveAppshotShortcut, type AppshotShortcut } from '../../shared/appshot';
import type { AppSettings } from '../../shared/settings';
import { Toggle } from '../components/Toggle';
import { Select } from '../components/ui/Select';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { cleanBridgeError } from '../utils/worktreeMessages';
import { cardStyle, lastRowStyle, rowStyle } from './SettingsPrimitives';
import { BrowserConnectorSettingsSection } from './BrowserConnectorSettingsSection';

export interface ComputerUseSettingsPanelProps {
  settings: AppSettings;
  update: (patch: Record<string, unknown>) => Promise<unknown>;
}

export const ComputerUseSettingsPanel: React.FC<ComputerUseSettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const cu = settings.computerUse;
  const [runtimeStatus, setRuntimeStatus] = useState<ComputerUseRuntimeStatus | null>(null);
  const [pingResult, setPingResult] = useState<string>('');
  const [appshotTesting, setAppshotTesting] = useState(false);
  const appshotShortcut = effectiveAppshotShortcut(cu.appshot);

  useEffect(() => {
    void window.qoder.computerUse
      ?.getStatus()
      .then((res) => setRuntimeStatus(res))
      .catch(() => undefined);
  }, [cu.enabled, cu.browser.connectorEnabled, cu.appshot.shortcut, cu.appshot.enabled]);

  const refreshAppshotStatus = async (expected?: AppshotShortcut) => {
    // The listener applies the setting asynchronously in main; poll briefly until the reported shortcut matches.
    for (let i = 0; i < 20; i += 1) {
      const status = await window.qoder.computerUse?.getStatus().catch(() => null);
      if (status) {
        setRuntimeStatus(status);
        if (!expected || status.appshotShortcut === expected) return;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  };

  const appshotStatusText = (() => {
    if (!runtimeStatus) return t('s22a.appshot.statusChecking');
    if (runtimeStatus.appshotShortcut === 'off') return t('s22a.appshot.statusOff');
    if (!runtimeStatus.appshotHelperAvailable) return t('s22a.appshot.statusUnavailable');
    if (runtimeStatus.appshotHookRunning) {
      return t('s22a.appshot.statusRunning', { shortcut: t(`s22a.appshot.shortcut_${runtimeStatus.appshotShortcut}`) });
    }
    return t('s22a.appshot.statusReady');
  })();

  const setAppshotShortcut = async (value: AppshotShortcut) => {
    try {
      await update({ computerUse: { appshot: { shortcut: value, enabled: value !== 'off' } } });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
    await refreshAppshotStatus(value);
  };

  const runAppshotTest = async () => {
    if (appshotTesting) return;
    setAppshotTesting(true);
    try {
      const payload = await window.qoder.computerUse.captureAppShot({ allowSelf: true, emitEvent: false });
      const sess = useSessionStore.getState();
      sess.setActiveTaskId(null);
      sess.enqueueComposerAttachment(payload.attachment);
      useAppStore.getState().navigate('new-task');
      pushToast(t('s22a.appshot.capturedToast', { title: payload.window.title || payload.window.app }), 'success');
    } catch (err) {
      pushToast(t('s22a.appshot.failed', { message: cleanBridgeError(err) }), 'error');
    } finally {
      setAppshotTesting(false);
      const status = await window.qoder.computerUse?.getStatus().catch(() => null);
      if (status) setRuntimeStatus(status);
    }
  };

  const refreshStatus = async () => {
    const status = await window.qoder.computerUse?.getStatus().catch(() => null);
    if (status) setRuntimeStatus(status);
  };

  // The same switches as Extensions → computer-use / playwright, so the active session follows at once.
  const setComputerUse = async (v: boolean) => {
    try {
      await window.qoder.mcp.setEnabled('computer-use', v);
      await update({ computerUse: { enabled: v } });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
    await refreshStatus();
  };
  const setBrowserConnector = async (v: boolean) => {
    try {
      await window.qoder.mcp.setEnabled('playwright', v);
      await update({ computerUse: { browser: { connectorEnabled: v } } });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
    await refreshStatus();
  };

  const handleCheckHelper = async () => {
    try {
      const pong = await window.qoder.computerUse.ping();
      const status = await window.qoder.computerUse.getStatus();
      setRuntimeStatus(status);
      setPingResult(t('s25.cu.online', { version: pong.version, tools: pong.toolCount ?? '?', ms: pong.latencyMs ?? 0 }));
      pushToast(t('s24i.misc.cuReady', { version: pong.version }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setPingResult(t('s24i.misc.cuUnavailable', { message: msg }));
      pushToast(t('s24i.misc.cuError', { message: msg }), 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('s24i.computerUseSettingsPanel.computerUse')}</h1>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
          Manage computer use capabilities available to local Agents, including browser connections.
        </div>
      </div>

      {/* Browser section */}
      <div>
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>{t('s24i.computerUseSettingsPanel.browser')}</div>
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
                    {runtimeStatus && !runtimeStatus.browserConnectorConfigured
                      ? t('s25.cu.browserMissing')
                      : (runtimeStatus?.browserConnectorEnabled ?? cu.browser.connectorEnabled)
                        ? 'Browser Playwright MCP bridge enabled.'
                        : 'Browser connector disabled.'}
                  </span>
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
              <span
                title={t('s24i.computerUseSettingsPanel.localChromeExtensionNativeMessaging')}
                style={{ color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center' }}
              >
                <Info size={14} />
              </span>
              <Toggle
                checked={runtimeStatus?.browserConnectorEnabled ?? cu.browser.connectorEnabled}
                disabled={runtimeStatus ? !runtimeStatus.browserConnectorConfigured : false}
                testId="cu-browser-toggle"
                ariaLabel={t('s25.cu.browserToggle')}
                onChange={(v) => void setBrowserConnector(v)}
              />
            </div>
          </div>
        </div>
      </div>

      {/* AppShot section (S22a-B) */}
      <div>
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>{t('s22a.appshot.sectionTitle')}</div>
        <div style={cardStyle} data-testid="appshot-settings-section">
          <div style={rowStyle}>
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
                <Camera size={16} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--text-primary)' }}>{t('s22a.appshot.shortcutLabel')}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{t('s22a.appshot.shortcutDesc')}</div>
              </div>
            </div>
            <Select
              className="qv-select"
              data-testid="appshot-shortcut-select"
              aria-label={t('s22a.appshot.shortcutLabel')}
              value={appshotShortcut}
              onChange={(e) => void setAppshotShortcut(e.target.value as AppshotShortcut)}
            >
              <option value="shiftShift">{t('s22a.appshot.shortcut_shiftShift')}</option>
              <option value="ctrlCtrl">{t('s22a.appshot.shortcut_ctrlCtrl')}</option>
              <option value="altAlt">{t('s22a.appshot.shortcut_altAlt')}</option>
              <option value="off">{t('s22a.appshot.shortcut_off')}</option>
            </Select>
          </div>
          <div style={lastRowStyle}>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)' }}>{t('s22a.appshot.statusTitle')}</span>
                <span
                  data-testid="appshot-status"
                  data-running={String(Boolean(runtimeStatus?.appshotHookRunning))}
                  data-available={runtimeStatus ? String(runtimeStatus.appshotHelperAvailable) : 'unknown'}
                  data-enabled={runtimeStatus ? String(runtimeStatus.appshotEnabled) : 'unknown'}
                  data-shortcut={runtimeStatus?.appshotShortcut ?? appshotShortcut}
                  style={{
                    fontSize: 11,
                    padding: '1px 7px',
                    borderRadius: 999,
                    background: !runtimeStatus
                      ? 'var(--bg-elevated)'
                      : runtimeStatus.appshotShortcut === 'off'
                        ? 'var(--bg-elevated)'
                        : runtimeStatus.appshotHookRunning
                          ? 'var(--ok-dim)'
                          : runtimeStatus.appshotHelperAvailable
                            ? 'var(--accent-dim)'
                            : 'var(--danger-dim)',
                    color: !runtimeStatus
                      ? 'var(--text-muted)'
                      : runtimeStatus.appshotShortcut === 'off'
                        ? 'var(--text-secondary)'
                        : runtimeStatus.appshotHookRunning
                          ? 'var(--ok)'
                          : runtimeStatus.appshotHelperAvailable
                            ? 'var(--accent)'
                            : 'var(--danger-soft)',
                  }}
                >
                  {appshotStatusText}
                </span>
              </div>
              <div data-testid="appshot-status-detail" style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4, wordBreak: 'break-word' }}>
                {runtimeStatus?.appshotReason || t('s22a.appshot.subtitle')}
              </div>
            </div>
            <button
              type="button"
              className="qv-btn qv-btn-accent"
              data-testid="appshot-test-btn"
              disabled={!runtimeStatus?.appshotHelperAvailable || appshotTesting}
              title={
                runtimeStatus?.appshotHelperAvailable
                  ? t('s22a.appshot.testHint')
                  : t('s22a.appshot.testDisabledHint', { reason: runtimeStatus?.appshotReason || t('s22a.appshot.helperMissing') })
              }
              onClick={() => void runAppshotTest()}
              style={{ flexShrink: 0 }}
            >
              <Camera size={13} /> {appshotTesting ? t('s22a.appshot.testing') : t('s22a.appshot.test')}
            </button>
          </div>
        </div>
      </div>

      {/* Computer Use section */}
      <div>
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>{t('s24i.computerUseSettingsPanel.computerUse2')}</div>
        <div style={cardStyle}>
          <div style={rowStyle}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--text-primary)' }}>{t('s24i.computerUseSettingsPanel.enableComputerUse')}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                Allow Qoder to inspect and operate desktop apps via PrintWindow/WGC, UI Automation, and SendInput.
              </div>
            </div>
            <Toggle checked={runtimeStatus?.enabled ?? cu.enabled} testId="cu-enable-toggle" ariaLabel={t('s24i.computerUseSettingsPanel.enableComputerUse')} onChange={(v) => void setComputerUse(v)} />
          </div>

          <div style={lastRowStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <Cpu size={15} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span>{t('s24i.computerUseSettingsPanel.windowsNativeHelper')}</span>
                  <span
                    data-testid="cu-helper-status"
                    data-available={runtimeStatus ? String(runtimeStatus.helperAvailable) : 'unknown'}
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
                <div data-testid="cu-helper-detail" style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  {pingResult || runtimeStatus?.helperPath || 'resources/computer-use/computer-use-helper.exe'}
                </div>
              </div>
            </div>
            <button type="button" className="qv-btn" data-testid="cu-check-helper" onClick={() => void handleCheckHelper()} style={{ flexShrink: 0 }}>
              Check helper
            </button>
          </div>
        </div>
      </div>

      <div style={{ height: 1, background: 'var(--border-subtle)', margin: '2px 0' }} />
      <BrowserConnectorSettingsSection />
    </div>
  );
};
