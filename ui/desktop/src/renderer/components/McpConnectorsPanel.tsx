import { confirmDialog } from './ui/ConfirmDialog';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { RefreshCw, ShieldCheck, ShieldAlert, Trash2, Key, Plus, Terminal, Globe, Cpu, Pencil, Stethoscope, Link2, LogOut } from 'lucide-react';
import type { McpAuthMode, McpServerStatus } from '../../shared/mcp';
import { Toggle } from './Toggle';
import { useAppStore } from '../store/appStore';
import { useSettingsStore } from '../store/settingsStore';
import { Select } from './ui/Select';
import { EmptyState } from './ui/EmptyState';
import { LoadingState } from './ui/LoadingState';

export interface McpConnectorsPanelProps {
  activeCwd?: string;
  showAdd?: boolean;
  onToggleAdd?: (open: boolean) => void;
  showHeaderBar?: boolean;
}

export const McpConnectorsPanel: React.FC<McpConnectorsPanelProps> = ({
  activeCwd,
  showAdd,
  onToggleAdd,
  showHeaderBar = true,
}) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const [servers, setServers] = useState<McpServerStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [internalShowAdd, setInternalShowAdd] = useState(false);
  const [expandedLogs, setExpandedLogs] = useState<Record<string, boolean>>({});
  const [tokenEditingFor, setTokenEditingFor] = useState<string | null>(null);
  const [tokenInput, setTokenInput] = useState('');

  // Add server form state
  const [srvType, setSrvType] = useState<'stdio' | 'http' | 'sse'>('stdio');
  const [srvName, setSrvName] = useState('');
  const [srvCommand, setSrvCommand] = useState('');
  const [srvArgs, setSrvArgs] = useState('');
  const [srvUrl, setSrvUrl] = useState('');
  const [srvEnv, setSrvEnv] = useState('');
  const [srvOAuthToken, setSrvOAuthToken] = useState('');
  const [srvAuthMode, setSrvAuthMode] = useState<McpAuthMode>('none');
  const [srvOAuthAuthUrl, setSrvOAuthAuthUrl] = useState('');
  const [srvOAuthTokenUrl, setSrvOAuthTokenUrl] = useState('');
  const [srvOAuthRegisterUrl, setSrvOAuthRegisterUrl] = useState('');
  const [srvOAuthClientId, setSrvOAuthClientId] = useState('');
  const [srvOAuthClientSecret, setSrvOAuthClientSecret] = useState('');
  const [srvOAuthScopes, setSrvOAuthScopes] = useState('');
  const [srvTrusted, setSrvTrusted] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Name of the server the form edits; null while adding. */
  const [editingName, setEditingName] = useState<string | null>(null);
  const [checking, setChecking] = useState<Record<string, boolean>>({});
  const [oauthBusy, setOauthBusy] = useState<string | null>(null);
  const oauthBrowser = useSettingsStore((s) => s.settings.mcp?.oauthBrowser ?? 'inApp');
  const updateSettings = useSettingsStore((s) => s.update);

  const resetForm = () => {
    setSrvName('');
    setSrvCommand('');
    setSrvArgs('');
    setSrvUrl('');
    setSrvEnv('');
    setSrvOAuthToken('');
    setSrvAuthMode('none');
    setSrvOAuthAuthUrl('');
    setSrvOAuthTokenUrl('');
    setSrvOAuthRegisterUrl('');
    setSrvOAuthClientId('');
    setSrvOAuthClientSecret('');
    setSrvOAuthScopes('');
    setSrvTrusted(false);
    setEditingName(null);
  };

  const startEdit = (srv: McpServerStatus) => {
    const cfg = srv.config;
    if (!cfg) return;
    setEditingName(srv.name);
    setSrvName(srv.name);
    setSrvType(srv.type === 'sse' ? 'sse' : srv.type === 'http' ? 'http' : 'stdio');
    setSrvCommand(cfg.command ?? '');
    setSrvArgs((cfg.args ?? []).join(' '));
    setSrvUrl(cfg.url ?? '');
    setSrvEnv((cfg.env ?? []).map((e) => `${e.name}=${e.secret ? '' : e.value ?? ''}`).join('\n'));
    setSrvOAuthToken('');
    setSrvAuthMode(cfg.authMode ?? srv.authMode ?? (srv.hasOAuthToken ? 'apiKey' : 'none'));
    setSrvOAuthAuthUrl(cfg.oauth?.authUrl ?? '');
    setSrvOAuthTokenUrl(cfg.oauth?.tokenUrl ?? '');
    setSrvOAuthRegisterUrl(cfg.oauth?.registerUrl ?? '');
    setSrvOAuthClientId(cfg.oauth?.clientId ?? '');
    setSrvOAuthClientSecret('');
    setSrvOAuthScopes((cfg.oauth?.scopes ?? []).join(' '));
    setSrvTrusted(srv.trusted);
    setAddOpen(true);
  };

  const runCheck = async (name: string) => {
    setChecking((c) => ({ ...c, [name]: true }));
    try {
      const next = await window.qoder.mcp.check(name);
      setServers(next);
      const h = next.find((x) => x.name === name)?.health;
      if (h) pushToast(h.ok ? t('s25.mcp.checkOk', { name, ms: h.latencyMs ?? 0 }) : t('s25.mcp.checkFailed', { name, error: h.error ?? '' }), h.ok ? 'success' : 'error');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setChecking((c) => ({ ...c, [name]: false }));
    }
  };

  const isAddOpen = showAdd !== undefined ? showAdd : internalShowAdd;
  const setAddOpen = (open: boolean) => {
    if (onToggleAdd) onToggleAdd(open);
    else setInternalShowAdd(open);
  };

  const refresh = useCallback(async () => {
    if (!window.qoder?.mcp) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setServers(await window.qoder.mcp.list(activeCwd));
    } finally {
      setLoading(false);
    }
  }, [activeCwd]);

  useEffect(() => {
    void refresh();
    if (!window.qoder?.mcp?.onStatusChanged) return;
    return window.qoder.mcp.onStatusChanged((next) => setServers(next));
  }, [refresh]);

  const handleAddServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!srvName.trim() || !window.qoder?.mcp) return;
    if (srvType === 'stdio' && !srvCommand.trim()) return;
    if ((srvType === 'http' || srvType === 'sse') && !srvUrl.trim()) return;

    setBusy(true);
    try {
      const authMode: McpAuthMode = srvType === 'stdio' ? 'none' : srvAuthMode;
      const scopes = srvOAuthScopes.trim().split(/[\s,]+/).filter(Boolean);
      const payload = {
        name: srvName.trim(),
        type: srvType,
        command: srvType === 'stdio' ? srvCommand.trim() : undefined,
        args:
          srvType === 'stdio' && srvArgs.trim()
            ? srvArgs.trim().split(/\s+/).filter(Boolean)
            : undefined,
        url: srvType !== 'stdio' ? srvUrl.trim() : undefined,
        env: srvType === 'stdio' ? parseEnvLines(srvEnv) : undefined,
        oauthToken: srvType !== 'stdio' && authMode === 'apiKey' ? srvOAuthToken.trim() || undefined : undefined,
        authMode,
        oauth:
          srvType !== 'stdio' && authMode === 'oauth'
            ? {
                enabled: true,
                authUrl: srvOAuthAuthUrl.trim(),
                tokenUrl: srvOAuthTokenUrl.trim(),
                registerUrl: srvOAuthRegisterUrl.trim(),
                clientId: srvOAuthClientId.trim(),
                ...(srvOAuthClientSecret.trim() ? { clientSecret: srvOAuthClientSecret.trim() } : {}),
                scopes,
              }
            : undefined,
        trusted: srvTrusted,
      };
      const wasEditing = editingName;
      const next = wasEditing ? await window.qoder.mcp.updateServer(wasEditing, payload) : await window.qoder.mcp.addServer(payload);
      setServers(next);
      const saved = next.find((x) => x.name === payload.name);
      resetForm();
      setAddOpen(false);
      if (srvType !== 'stdio' && authMode === 'oauth' && !saved?.oauth?.authorized) {
        pushToast(t('s22c.oauth.savedOAuth'), 'success');
      } else {
        pushToast(wasEditing ? t('s25.mcp.updated', { name: payload.name }) : t('mcpUi.addedToast', { name: payload.name }), 'success');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const authorizeOAuth = async (srvName: string) => {
    setOauthBusy(srvName);
    try {
      await window.qoder.mcp.authorizeOAuth(srvName);
      pushToast(t('s22c.oauth.authorizationBrowserOpened'), 'info');
    } catch (err) {
      pushToast(t('s22c.oauth.authorizationFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setOauthBusy(null);
    }
  };

  const clearOAuth = async (srvName: string) => {
    setOauthBusy(srvName);
    try {
      const next = await window.qoder.mcp.clearOAuth(srvName);
      setServers(next);
      pushToast(t('s22c.oauth.cleared'), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setOauthBusy(null);
    }
  };

  const statusColor = (st: McpServerStatus['state']): string => {
    if (st === 'connected') return 'var(--ok)';
    if (st === 'connecting') return 'var(--accent)';
    if (st === 'error') return 'var(--danger)';
    return 'var(--text-faint)';
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {showHeaderBar && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div className="s28-section-title">
            {t('mcpUi.configuredTitle', { count: servers.length })}
          </div>
          <button
            type="button"
            className="qv-btn qv-btn-primary"
            style={{ height: 30 }}
            onClick={() => setAddOpen(!isAddOpen)}
          >
            <Plus size={13} />
            <span>{t('mcpUi.addServer')}</span>
          </button>
        </div>
      )}

      {isAddOpen && (
        <form
          onSubmit={(e) => void handleAddServer(e)}
          data-testid="mcp-server-form"
          data-mode={editingName ? 'edit' : 'add'}
          style={{
            padding: 16,
            borderRadius: 12,
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-raised)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ fontSize: 13.5, fontWeight: 600 }}>
            {editingName ? t('s25.mcp.editTitle', { name: editingName }) : t('mcpUi.connectTitle')}
          </div>
          {editingName && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('s25.mcp.editSecretsHint')}</div>}
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="qv-input"
              style={{ flex: 1 }}
              placeholder={t('mcpUi.namePlaceholder')}
              data-testid="mcp-add-name"
              value={srvName}
              onChange={(e) => setSrvName(e.target.value)}
            />
            <Select
              className="qv-select"
              style={{ width: 130 }}
              value={srvType}
              onChange={(e) => setSrvType(e.target.value as 'stdio' | 'http' | 'sse')}
            >
              <option value="stdio">stdio</option>
              <option value="http">http</option>
              <option value="sse">sse</option>
            </Select>
          </div>

          {srvType === 'stdio' ? (
            <>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="qv-input"
                  style={{ flex: 1 }}
                  placeholder={t('mcpUi.commandPlaceholder')}
                  data-testid="mcp-add-command"
                  value={srvCommand}
                  onChange={(e) => setSrvCommand(e.target.value)}
                />
                <input
                  className="qv-input"
                  style={{ flex: 2 }}
                  placeholder={t('mcpUi.argsPlaceholder')}
                  data-testid="mcp-add-args"
                  value={srvArgs}
                  onChange={(e) => setSrvArgs(e.target.value)}
                />
              </div>
              <textarea
                className="qv-input"
                data-testid="mcp-add-env"
                rows={2}
                spellCheck={false}
                style={{ fontFamily: 'var(--font-mono)', fontSize: 12, resize: 'vertical', height: 'auto' }}
                placeholder={t('mcpUi.envPlaceholder')}
                value={srvEnv}
                onChange={(e) => setSrvEnv(e.target.value)}
              />
            </>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="qv-input"
                  style={{ flex: 2 }}
                  placeholder={t('mcpUi.urlPlaceholder')}
                  data-testid="mcp-add-url"
                  value={srvUrl}
                  onChange={(e) => setSrvUrl(e.target.value)}
                />
                <Select
                  className="qv-select"
                  style={{ width: 150 }}
                  data-testid="mcp-add-auth-mode"
                  aria-label={t('s22c.oauth.authSection')}
                  value={srvAuthMode}
                  onChange={(e) => setSrvAuthMode(e.target.value as McpAuthMode)}
                >
                  <option value="none">{t('s22c.oauth.authNone')}</option>
                  <option value="apiKey">{t('s22c.oauth.authApiKey')}</option>
                  <option value="oauth">{t('s22c.oauth.authOAuth')}</option>
                </Select>
              </div>
              {srvAuthMode === 'apiKey' && (
                <input
                  type="password"
                  className="qv-input"
                  placeholder={t('mcpUi.oauthPlaceholder')}
                  data-testid="mcp-add-oauth-token"
                  value={srvOAuthToken}
                  onChange={(e) => setSrvOAuthToken(e.target.value)}
                />
              )}
              {srvAuthMode === 'oauth' && (
                <div
                  data-testid="mcp-oauth-fields"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: 8,
                    padding: 10,
                    borderRadius: 10,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-app)',
                  }}
                >
                  <input
                    className="qv-input"
                    placeholder={t('s22c.oauth.authUrl')}
                    data-testid="mcp-add-oauth-auth-url"
                    value={srvOAuthAuthUrl}
                    onChange={(e) => setSrvOAuthAuthUrl(e.target.value)}
                  />
                  <input
                    className="qv-input"
                    placeholder={t('s22c.oauth.tokenUrl')}
                    data-testid="mcp-add-oauth-token-url"
                    value={srvOAuthTokenUrl}
                    onChange={(e) => setSrvOAuthTokenUrl(e.target.value)}
                  />
                  <input
                    className="qv-input"
                    placeholder={t('s22c.oauth.registerUrl')}
                    data-testid="mcp-add-oauth-register-url"
                    value={srvOAuthRegisterUrl}
                    onChange={(e) => setSrvOAuthRegisterUrl(e.target.value)}
                  />
                  <input
                    className="qv-input"
                    placeholder={t('s22c.oauth.clientId')}
                    data-testid="mcp-add-oauth-client-id"
                    value={srvOAuthClientId}
                    onChange={(e) => setSrvOAuthClientId(e.target.value)}
                  />
                  <input
                    type="password"
                    className="qv-input"
                    placeholder={t('s22c.oauth.clientSecret')}
                    data-testid="mcp-add-oauth-client-secret"
                    value={srvOAuthClientSecret}
                    onChange={(e) => setSrvOAuthClientSecret(e.target.value)}
                  />
                  <input
                    className="qv-input"
                    placeholder={t('s22c.oauth.scopes')}
                    data-testid="mcp-add-oauth-scopes"
                    value={srvOAuthScopes}
                    onChange={(e) => setSrvOAuthScopes(e.target.value)}
                  />
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-muted)', gridColumn: '1 / -1' }}>
                    <span>{t('s22c.oauth.openIn')}</span>
                    <Select
                      className="qv-select"
                      style={{ width: 190 }}
                      data-testid="mcp-oauth-browser"
                      value={oauthBrowser}
                      onChange={(e) => void updateSettings({ mcp: { oauthBrowser: e.target.value } })}
                    >
                      <option value="inApp">{t('s22c.oauth.openInApp')}</option>
                      <option value="system">{t('s22c.oauth.openInSystem')}</option>
                    </Select>
                  </label>
                </div>
              )}
            </>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-secondary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={srvTrusted}
                onChange={(e) => setSrvTrusted(e.target.checked)}
              />
              <span>{t('mcpUi.trustFullAccess')}</span>
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="qv-btn"
                onClick={() => {
                  resetForm();
                  setAddOpen(false);
                }}
              >
                {t('common.cancel')}
              </button>
              <button type="submit" className="qv-btn qv-btn-primary" data-testid="mcp-add-submit" disabled={busy}>
                {busy ? t('mcpUi.connecting') : editingName ? t('s25.mcp.saveChanges') : t('mcpUi.saveAndConnect')}
              </button>
            </div>
          </div>
        </form>
      )}

      {loading && servers.length === 0 ? (
        <LoadingState label={t('s28.extensions.loadingConnectors')} skeletonLines={3} testId="mcp-loading" />
      ) : servers.length === 0 ? (
        <EmptyState
          icon={<Globe size={20} />}
          title={t('mcpUi.empty')}
          description={t('s28.extensions.connectorsHint')}
          testId="mcp-empty"
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {servers.map((srv) => (
            <div
              key={srv.name}
              style={{
                padding: '14px 16px',
                borderRadius: 12,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-raised)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <span
                    title={srv.state}
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 9999,
                      background: statusColor(srv.state),
                      flexShrink: 0,
                    }}
                  />
                  {srv.type === 'stdio' ? (
                    <Terminal size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                  ) : srv.type === 'in-process' ? (
                    <Cpu size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                  ) : (
                    <Globe size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                  )}
                  <span style={{ fontSize: 13.5, fontWeight: 600 }}>{srv.name}</span>
                  <span className="qv-badge-beta">{srv.type}</span>
                  <span style={{ fontSize: 11, color: 'var(--text-faint)' }}>{srv.scope}</span>
                  <span
                    data-testid={`mcp-health-${srv.name}`}
                    data-ok={srv.health ? String(srv.health.ok) : 'unknown'}
                    data-source={srv.health?.source ?? 'none'}
                    title={srv.health ? t('s25.mcp.checkedAt', { time: new Date(srv.health.checkedAt).toLocaleTimeString() }) : undefined}
                    style={{ fontSize: 11.5, color: srv.state === 'error' || srv.health?.ok === false ? 'var(--danger-soft)' : 'var(--text-muted)' }}
                  >
                    {healthLabel(srv, t)}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="qv-btn"
                    style={{ height: 28, color: srv.trusted ? 'var(--ok)' : 'var(--text-muted)' }}
                    title={srv.trusted ? t('mcpUi.trustedTitle') : t('mcpUi.untrustedTitle')}
                    onClick={async () => setServers(await window.qoder.mcp.setTrusted(srv.name, !srv.trusted))}
                  >
                    {srv.trusted ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />}
                    <span>{srv.trusted ? t('mcpUi.trusted') : t('mcpUi.untrusted')}</span>
                  </button>

                  {(srv.type === 'http' || srv.type === 'sse') && srv.authMode !== 'oauth' && (
                    <button
                      type="button"
                      className="qv-btn"
                      style={{ height: 28 }}
                      onClick={() => {
                        if (tokenEditingFor === srv.name) {
                          setTokenEditingFor(null);
                        } else {
                          setTokenEditingFor(srv.name);
                          setTokenInput('');
                        }
                      }}
                    >
                      <Key size={13} />
                      <span>{srv.hasOAuthToken ? t('mcpUi.oauthStored') : t('mcpUi.setToken')}</span>
                    </button>
                  )}

                  {srv.type !== 'in-process' && (
                    <button
                      type="button"
                      className="qv-btn"
                      style={{ height: 28, padding: '0 8px' }}
                      data-testid={`mcp-check-${srv.name}`}
                      title={t('s25.mcp.check')}
                      aria-label={t('s25.mcp.checkAria', { name: srv.name })}
                      disabled={checking[srv.name]}
                      onClick={() => void runCheck(srv.name)}
                    >
                      <Stethoscope size={13} className={checking[srv.name] ? 'spin' : undefined} />
                    </button>
                  )}
                  {srv.scope === 'global' && srv.config && (
                    <button
                      type="button"
                      className="qv-btn"
                      style={{ height: 28, padding: '0 8px' }}
                      data-testid={`mcp-edit-${srv.name}`}
                      title={t('s25.mcp.edit')}
                      aria-label={t('s25.mcp.editAria', { name: srv.name })}
                      onClick={() => startEdit(srv)}
                    >
                      <Pencil size={13} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="qv-btn"
                    style={{ height: 28, padding: '0 8px' }}
                    title={t('mcpUi.restartTitle')}
                    aria-label={t('mcpUi.restartTitle')}
                    onClick={async () => setServers(await window.qoder.mcp.restart(srv.name))}
                  >
                    <RefreshCw size={13} />
                  </button>

                  <Toggle
                    checked={srv.enabled}
                    testId={`mcp-toggle-${srv.name}`}
                    ariaLabel={t('mcpUi.enableAria', { name: srv.name })}
                    onChange={async (v) => setServers(await window.qoder.mcp.setEnabled(srv.name, v))}
                  />

                  {srv.scope === 'global' && (
                    <button
                      type="button"
                      className="qv-btn"
                      style={{ height: 28, padding: '0 8px', color: 'var(--danger-soft)' }}
                      title={t('mcpUi.removeTitle', { name: srv.name })}
                      aria-label={t('mcpUi.removeTitle', { name: srv.name })}
                      onClick={async () => {
                        if (!(await confirmDialog({ title: t('s24.confirm.genericTitle'), body: t('common.confirmRemoveServer', { name: srv.name }), confirmLabel: t('s24.confirm.actionRemove'), danger: true }))) return;
                        setServers(await window.qoder.mcp.removeServer(srv.name));
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>

              {(srv.type === 'http' || srv.type === 'sse') && srv.authMode === 'oauth' && srv.oauth?.configured && (
                <div
                  data-testid={`mcp-oauth-panel-${srv.name}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    flexWrap: 'wrap',
                    padding: '8px 10px',
                    borderRadius: 9,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-app)',
                  }}
                >
                  <span
                    data-testid={`mcp-oauth-status-${srv.name}`}
                    data-authorized={srv.oauth.authorized && !srv.oauth.expired ? 'true' : 'false'}
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color: srv.oauth.authorized && !srv.oauth.expired ? 'var(--ok)' : srv.oauth.expired ? 'var(--danger-soft)' : 'var(--text-muted)',
                    }}
                  >
                    {srv.oauth.authorizing
                      ? t('s22c.oauth.callbackWaiting')
                      : srv.oauth.authorized && srv.oauth.expired
                        ? t('s22c.oauth.expired')
                        : srv.oauth.authorized
                          ? t('s22c.oauth.authorized')
                          : t('s22c.oauth.notAuthorized')}
                  </span>
                  {srv.oauth.authorized && (
                    <span style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>{t('s22c.oauth.tokenStored')}</span>
                  )}
                  <div style={{ flex: 1 }} />
                  <button
                    type="button"
                    className="qv-btn qv-btn-primary"
                    style={{ height: 28 }}
                    data-testid={`mcp-oauth-authorize-${srv.name}`}
                    disabled={oauthBusy === srv.name || srv.oauth.authorizing}
                    onClick={() => void authorizeOAuth(srv.name)}
                  >
                    <Link2 size={13} />
                    <span>
                      {srv.oauth.authorized ? t('s22c.oauth.reauthorize') : t('s22c.oauth.authorize')}
                    </span>
                  </button>
                  {(srv.oauth.authorized || srv.hasOAuthToken || srv.oauth.hasRefreshToken) && (
                    <button
                      type="button"
                      className="qv-btn"
                      style={{ height: 28, color: 'var(--danger-soft)' }}
                      data-testid={`mcp-oauth-clear-${srv.name}`}
                      disabled={oauthBusy === srv.name}
                      onClick={() => void clearOAuth(srv.name)}
                    >
                      <LogOut size={13} />
                      <span>{t('s22c.oauth.clear')}</span>
                    </button>
                  )}
                  {!srv.oauth.authorized && !srv.oauth.authorizing && (
                    <div data-testid={`mcp-oauth-note-${srv.name}`} style={{ flexBasis: '100%', fontSize: 12, color: 'var(--text-muted)' }}>
                      {t('s22c.oauth.savedOAuthDescription')}
                    </div>
                  )}
                  {srv.oauth.lastError && !srv.oauth.authorizing && (
                    <div data-testid={`mcp-oauth-error-${srv.name}`} style={{ flexBasis: '100%', fontSize: 12, color: 'var(--danger-soft)' }}>
                      {t('s22c.oauth.authorizationFailed', { error: srv.oauth.lastError })}
                    </div>
                  )}
                </div>
              )}

              {tokenEditingFor === srv.name && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="password"
                    className="qv-input"
                    style={{ flex: 1, height: 28 }}
                    placeholder={t('mcpUi.tokenPlaceholder')}
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="qv-btn qv-btn-primary"
                    style={{ height: 28 }}
                    onClick={async () => {
                      if (!tokenInput.trim()) return;
                      setServers(await window.qoder.mcp.setOAuthToken(srv.name, tokenInput.trim()));
                      setTokenEditingFor(null);
                      setTokenInput('');
                    }}
                  >
                    {t('mcpUi.saveToVault')}
                  </button>
                  {srv.hasOAuthToken && (
                    <button
                      type="button"
                      className="qv-btn"
                      style={{ height: 28, color: 'var(--danger-soft)' }}
                      onClick={async () => {
                        setServers(await window.qoder.mcp.clearOAuthToken(srv.name));
                        setTokenEditingFor(null);
                      }}
                    >
                      {t('mcpUi.logout')}
                    </button>
                  )}
                </div>
              )}

              {srv.health && !srv.health.ok && srv.health.error && srv.health.error !== srv.error && (
                <div data-testid={`mcp-health-error-${srv.name}`} style={{ fontSize: 12, color: 'var(--danger-soft)', fontFamily: 'var(--font-mono)' }}>
                  {srv.health.error}
                </div>
              )}
              {srv.error && (
                <div style={{ fontSize: 12, color: 'var(--danger-soft)', fontFamily: 'var(--font-mono)' }}>
                  {srv.error}
                </div>
              )}

              {srv.tools.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {srv.tools.map((tool) => (
                    <span
                      key={tool.fullName}
                      title={tool.description || tool.fullName}
                      style={{
                        fontSize: 11.5,
                        fontFamily: 'var(--font-mono)',
                        padding: '3px 8px',
                        borderRadius: 6,
                        background: 'var(--bg-app)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {tool.name}
                    </span>
                  ))}
                </div>
              )}

              {srv.logs.length > 0 && (
                <div>
                  <button
                    type="button"
                    style={{ fontSize: 11.5, color: 'var(--text-muted)' }}
                    onClick={() =>
                      setExpandedLogs((prev) => ({ ...prev, [srv.name]: !prev[srv.name] }))
                    }
                  >
                    {expandedLogs[srv.name] ? t('mcpUi.hideLogs') : t('mcpUi.showLogs', { count: srv.logs.length })}
                  </button>
                  {expandedLogs[srv.name] && (
                    <pre
                      style={{
                        margin: '6px 0 0',
                        padding: 8,
                        borderRadius: 6,
                        background: 'var(--bg-code)',
                        fontSize: 11,
                        fontFamily: 'var(--font-mono)',
                        color: 'var(--text-muted)',
                        maxHeight: 120,
                        overflowY: 'auto',
                        whiteSpace: 'pre-wrap',
                      }}
                    >
                      {srv.logs.join('\n')}
                    </pre>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

type TFn = TFunction;

/** One honest line: a real check result when there is one, otherwise only what the config says. */
export function healthLabel(srv: McpServerStatus, t: TFn): string {
  const h = srv.health;
  if (srv.state === 'disabled') return t('s25.mcp.disabled');
  if (srv.state === 'error' && !h) return t('s25.mcp.error');
  if (!h) return t('s25.mcp.notChecked', { count: srv.tools.length });
  if (!h.ok) return t('s25.mcp.unhealthy');
  const tools = h.toolCount ?? srv.tools.length;
  return h.source === 'session'
    ? t('s25.mcp.liveInSession', { count: tools })
    : t('s25.mcp.healthy', { count: tools, ms: h.latencyMs ?? 0 });
}

/** `KEY=value` lines → env map; blank lines and `#` comments are skipped; on edit a blank secret (`KEY=`) keeps the stored value. */
export function parseEnvLines(text: string): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return Object.keys(out).length ? out : undefined;
}
