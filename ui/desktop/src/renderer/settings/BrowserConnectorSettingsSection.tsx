import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Plug,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { BrowserConnectorStatus } from '../../shared/browserConnector';
import { Toggle } from '../components/Toggle';
import { confirmDialog } from '../components/ui/ConfirmDialog';
import { useAppStore } from '../store/appStore';
import { cardStyle, sectionTitleStyle } from './SettingsPrimitives';

const paddedCardStyle: React.CSSProperties = { ...cardStyle, padding: '14px 16px' };

const pill = (color: string): React.CSSProperties => ({
  fontSize: 11,
  padding: '1px 7px',
  borderRadius: 999,
  background: `color-mix(in srgb, ${color} 16%, transparent)`,
  color,
  whiteSpace: 'nowrap',
});

const btnStyle = (danger = false): React.CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  border: `1px solid ${danger ? 'color-mix(in srgb, var(--danger) 40%, var(--border-subtle))' : 'var(--border-subtle)'}`,
  background: 'var(--bg-elevated)',
  color: danger ? 'var(--danger)' : 'var(--text-primary)',
  borderRadius: 9,
  padding: '5px 10px',
  fontSize: 12,
  cursor: 'pointer',
});

function timeText(at: number): string {
  try {
    return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return '';
  }
}

export const BrowserConnectorSettingsSection: React.FC = () => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const [status, setStatus] = useState<BrowserConnectorStatus | null>(null);
  const [busy, setBusy] = useState<string>('');

  useEffect(() => {
    let alive = true;
    void window.qoder.browserConnector
      ?.getStatus()
      .then((s) => alive && setStatus(s))
      .catch((err) => pushToast(err instanceof Error ? err.message : String(err), 'error'));
    const off = window.qoder.browserConnector?.onChanged((s) => {
      if (alive) setStatus(s);
    });
    return () => {
      alive = false;
      off?.();
    };
  }, [pushToast]);

  const run = async (label: string, fn: () => Promise<BrowserConnectorStatus>) => {
    setBusy(label);
    try {
      setStatus(await fn());
    } catch (err) {
      pushToast(t('s23.connector.error', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy('');
    }
  };

  const toggle = async (enabled: boolean) => {
    await run('enable', () => window.qoder.browserConnector.setEnabled(enabled));
    if (enabled) pushToast(t('s23.connector.running', { port: status?.port ?? '…' }), 'success');
  };

  const copyPath = async () => {
    const path = status?.nativeHost.extensionPath ?? '';
    if (!path) return;
    try {
      await navigator.clipboard.writeText(path);
      pushToast(t('s23.connector.copied'), 'success');
    } catch {
      pushToast(path, 'info');
    }
  };

  const confirmRevoke = async () => {
    const ok = await confirmDialog({
      title: t('s23.connector.revokeAll'),
      body: t('s23.connector.revokeDesc'),
      confirmLabel: t('s23.connector.revoke'),
      danger: true,
    });
    if (!ok) return;
    await run('revoke', () => window.qoder.browserConnector.revoke());
  };

  const enabled = status?.enabled ?? false;
  const host = status?.nativeHost;
  const ext = status?.extensionInstall;
  const port = status?.port ?? null;
  const code = status?.pairingCode;
  const log = [...(status?.actionLog ?? [])].reverse();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }} data-testid="connector-settings-section">
      <div>
        <h2 className="s28-settings-h1">{t('s23.connector.sectionTitle')}</h2>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>{t('s23.connector.subtitle')}</div>
      </div>

      <div style={paddedCardStyle} data-testid="connector-main-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '2px 0' }}>
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: 9,
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              display: 'grid',
              placeItems: 'center',
              color: 'var(--text-secondary)',
              flexShrink: 0,
            }}
          >
            <Globe size={17} />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="s28-card-title">{t('s23.connector.enable')}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{t('s23.connector.enableDesc')}</div>
          </div>
          <Toggle
            testId="connector-enabled-toggle"
            checked={enabled}
            disabled={busy !== ''}
            ariaLabel={t('s23.connector.enable')}
            onChange={(v) => void toggle(v)}
          />
        </div>
        <div style={{ height: 1, background: 'var(--border-subtle)', margin: '12px 0' }} />
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }} data-testid="connector-status" data-running={String(Boolean(status?.running))} data-installed={String(Boolean(host?.installed))}>
          <span style={pill(enabled && port ? 'var(--ok)' : 'var(--text-muted)')} data-testid="connector-bridge-status">
            <Plug size={11} style={{ verticalAlign: -2, marginRight: 4 }} />
            {enabled && port ? t('s23.connector.running', { port }) : t('s23.connector.stopped')}
          </span>
          <span style={pill(host?.installed ? 'var(--ok)' : 'var(--danger)')} data-testid="connector-host-status">
            {host?.installed ? t('s23.connector.hostInstalled') : t('s23.connector.hostMissing')}
          </span>
          <span style={pill('var(--text-secondary)')} data-testid="connector-version">
            {t('s23.connector.extensionVersion', { version: ext?.extensionVersion || '…', protocol: status?.protocolVersion ?? 2 })}
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          <button
            type="button"
            style={btnStyle()}
            data-testid="connector-install-host"
            disabled={busy !== ''}
            onClick={() => void run('install', () => window.qoder.browserConnector.installHost())}
          >
            <ShieldCheck size={13} />
            {busy === 'install' ? t('s23.connector.installing') : host?.installed ? t('s23.connector.reinstall') : t('s23.connector.install')}
          </button>
          <button
            type="button"
            style={btnStyle(true)}
            data-testid="connector-remove-host"
            disabled={busy !== '' || !host?.installed}
            onClick={() => void run('remove', () => window.qoder.browserConnector.removeHost())}
          >
            <Trash2 size={13} />
            {t('s23.connector.remove')}
          </button>
          <button
            type="button"
            style={btnStyle()}
            data-testid="connector-open-chrome"
            onClick={() => void window.qoder.browserConnector.openExtensionsPage('chrome')}
          >
            <ExternalLink size={13} />
            {t('s23.connector.openChrome')}
          </button>
          <button
            type="button"
            style={btnStyle()}
            data-testid="connector-open-edge"
            onClick={() => void window.qoder.browserConnector.openExtensionsPage('edge')}
          >
            <ExternalLink size={13} />
            {t('s23.connector.openEdge')}
          </button>
        </div>

        <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 10, background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>{t('s23.connector.instructionsTitle')}</div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>{t('s23.connector.instructions')}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
            <code
              data-testid="connector-extension-path"
              style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11.5, color: 'var(--text-muted)' }}
              title={host?.extensionPath ?? ''}
            >
              {host?.extensionPath ?? '…'}
            </code>
            <button type="button" style={btnStyle()} data-testid="connector-copy-path" onClick={() => void copyPath()}>
              <Copy size={12} />
              {t('s23.connector.copyPath')}
            </button>
          </div>
        </div>
      </div>

      <div>
        <div style={sectionTitleStyle}>{t('s23.connector.extInstallTitle')}</div>
        <div style={paddedCardStyle} data-testid="connector-extension-install-card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.55 }}>{t('s23.connector.extInstallDesc')}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 10 }}>
            <span
              data-testid="connector-extension-install-status"
              data-installed={String(Boolean(ext?.installed))}
              data-chrome={String(Boolean(ext?.chromePolicy))}
              data-edge={String(Boolean(ext?.edgePolicy))}
              style={pill(ext?.installed ? 'var(--ok)' : 'var(--text-muted)')}
            >
              {ext?.installed ? t('s23.connector.extInstalledPolicy') : t('s23.connector.extNotInstalled')}
            </span>
            {ext?.installed ? (
              <span data-testid="connector-extension-restart-hint" style={pill('var(--accent)')}>
                {t('s23.connector.extRestartHint')}
              </span>
            ) : null}
            {ext?.crxAvailable === false ? (
              <span data-testid="connector-extension-crx-missing" style={pill('var(--danger)')}>
                {t('s23.connector.extCrxMissing')}
              </span>
            ) : null}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            <button
              type="button"
              style={btnStyle()}
              data-testid="connector-install-extension"
              disabled={busy !== '' || ext?.crxAvailable === false}
              onClick={() => void run('install-extension', () => window.qoder.browserConnector.installExtension())}
            >
              <ShieldCheck size={13} />
              {busy === 'install-extension' ? t('s23.connector.extInstalling') : t('s23.connector.extInstallBtn')}
            </button>
            <button
              type="button"
              style={btnStyle(true)}
              data-testid="connector-uninstall-extension"
              disabled={busy !== '' || !ext?.installed}
              onClick={() => void run('uninstall-extension', () => window.qoder.browserConnector.uninstallExtension())}
            >
              <Trash2 size={13} />
              {t('s23.connector.extUninstallBtn')}
            </button>
          </div>
          <div style={{ marginTop: 10, fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.55 }}>
            {ext?.updateUrl ? (
              <div data-testid="connector-extension-update-url" style={{ wordBreak: 'break-all' }}>
                {t('s23.connector.extUpdateEndpoint', { url: ext.updateUrl })}
              </div>
            ) : null}
            <div data-testid="connector-extension-id">
              {t('s23.connector.extIdLabel', { id: ext?.extensionId ?? status?.extensionId ?? '' })}
            </div>
            {ext?.error ? (
              <div data-testid="connector-extension-install-error" style={{ color: 'var(--danger)' }}>
                {ext.error}
              </div>
            ) : null}
          </div>
          <div data-testid="connector-extension-unpacked-note" style={{ marginTop: 10, fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.55 }}>
            {t('s23.connector.extUnpackedNote')}
          </div>
          <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>{t('s23.connector.extStoreTitle')}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>{t('s23.connector.extStoreDesc')}</div>
          </div>
        </div>
      </div>

      <div>
        <div style={sectionTitleStyle}>{t('s23.connector.pairingTitle')}</div>
        <div style={paddedCardStyle} data-testid="connector-pairing-card">
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 10 }}>{t('s23.connector.pairingDesc')}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div
              data-testid="connector-pairing-code"
              data-code={code?.code ?? ''}
              style={{
                fontFamily: 'ui-monospace, Consolas, monospace',
                fontSize: 24,
                letterSpacing: 4,
                fontWeight: 700,
                padding: '6px 14px',
                borderRadius: 10,
                border: '1px dashed var(--border-subtle)',
                background: 'var(--bg-elevated)',
                color: code ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              {code ? code.code : '••••••'}
            </div>
            <button
              type="button"
              style={btnStyle()}
              data-testid="connector-generate-code"
              disabled={busy !== ''}
              onClick={() => void run('code', () => window.qoder.browserConnector.generateCode())}
            >
              <KeyRound size={13} />
              {code ? t('s23.connector.refreshCode') : t('s23.connector.generateCode')}
            </button>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Clock size={12} />
              {code ? t('s23.connector.codeExpires', { time: timeText(code.expiresAt) }) : t('s23.connector.noCode')}
            </span>
          </div>
        </div>
      </div>

      <div>
        <div style={sectionTitleStyle}>{t('s23.connector.browsersTitle')}</div>
        <div style={paddedCardStyle} data-testid="connector-instances">
          {!status?.instances.length ? (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{t('s23.connector.noBrowsers')}</div>
          ) : (
            status.instances.map((instance) => (
              <div
                key={instance.id}
                data-testid={`connector-instance-${instance.id}`}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--border-subtle)' }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 7 }}>
                    <span>{instance.displayName || instance.browserType}</span>
                    {instance.active ? <span style={pill('var(--ok)')}>{t('s23.connector.active')}</span> : null}
                  </div>
                  <div className="s28-settings-hint">
                    {instance.browserType} · v{instance.extensionVersion} · {instance.id.slice(0, 18)} · {t('s23.connector.connectedSince', { time: timeText(instance.connectedAt) })}
                  </div>
                </div>
                {!instance.active ? (
                  <button
                    type="button"
                    style={btnStyle()}
                    data-testid={`connector-switch-${instance.id}`}
                    onClick={() => void run('active', () => window.qoder.browserConnector.setActive(instance.id))}
                  >
                    <RefreshCw size={12} />
                    {t('s23.connector.switchConnection')}
                  </button>
                ) : null}
              </div>
            ))
          )}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 10 }}>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('s23.connector.revokeDesc')}</span>
            <button
              type="button"
              style={btnStyle(true)}
              data-testid="connector-revoke"
              disabled={busy !== '' || !(status?.instances.length || code)}
              onClick={() => void confirmRevoke()}
            >
              <X size={13} />
              {t('s23.connector.revokeAll')}
            </button>
          </div>
        </div>
      </div>

      <div>
        <div style={sectionTitleStyle}>{t('s23.connector.sitesTitle')}</div>
        <div style={paddedCardStyle} data-testid="connector-sites">
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>{t('s23.connector.sitesDesc')}</div>
          {!status?.sitePermissions.length ? (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{t('s23.connector.noSites')}</div>
          ) : (
            status.sitePermissions.map((site) => (
              <div key={site.origin} data-testid={`connector-site-${site.origin}`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: '1px solid var(--border-subtle)' }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{site.origin}</span>
                <span style={pill(site.readOnly ? 'var(--accent)' : 'var(--ok)')}>
                  {site.readOnly ? t('s23.connector.readOnly') : t('s23.connector.fullAccess')}
                </span>
                <button
                  type="button"
                  style={btnStyle(true)}
                  data-testid={`connector-remove-site-${site.origin}`}
                  onClick={() => void run('site', () => window.qoder.browserConnector.removeSite(site.origin))}
                >
                  {t('s23.connector.removeSite')}
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      <div>
        <div style={sectionTitleStyle}>{t('s23.connector.logTitle')}</div>
        <div style={paddedCardStyle} data-testid="connector-action-log">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('s23.connector.logDesc')}</span>
            <button
              type="button"
              style={btnStyle(true)}
              data-testid="connector-clear-log"
              disabled={!log.length}
              onClick={() => void run('clear', () => window.qoder.browserConnector.clearLog())}
            >
              <Trash2 size={12} />
              {t('s23.connector.clearLog')}
            </button>
          </div>
          {!log.length ? (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }} data-testid="connector-log-empty">{t('s23.connector.noLog')}</div>
          ) : (
            log.slice(0, 12).map((entry) => (
              <div key={entry.id} data-testid="connector-log-entry" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', borderBottom: '1px solid var(--border-subtle)', fontSize: 12 }}>
                <span style={{ color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{timeText(entry.at)}</span>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={`${entry.tabTitle} — ${entry.tabUrl}`}>
                  {entry.action}
                </span>
                <span style={pill(entry.outcome === 'ok' ? 'var(--ok)' : entry.outcome === 'denied' ? 'var(--danger)' : 'var(--text-muted)')}>
                  {entry.outcome === 'ok' ? <Check size={10} style={{ verticalAlign: -1 }} /> : null} {t(`s23.connector.outcome${entry.outcome[0].toUpperCase()}${entry.outcome.slice(1)}`)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
