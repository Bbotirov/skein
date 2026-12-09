import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  Database,
  Download,
  GitBranch,
  Globe,
  Laptop,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import type { WorkspaceScanResult } from '../../shared/ipc';
import { Toggle } from '../components/Toggle';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { cardStyle, sectionTitleStyle, SettingRow, type SettingsPanelProps } from './SettingsPrimitives';

function useActiveWorkspacePath(): { activePath: string; workspaceName: string } {
  const workspaces = useSessionStore((s) => s.workspaces);
  const activeId = useSessionStore((s) => s.activeWorkspaceId);
  const active = workspaces.find((w) => w.id === activeId) ?? workspaces[0];
  return {
    activePath: active?.path ?? '',
    workspaceName: active?.name ?? 'No active workspace',
  };
}

export const GitSettingsPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  const { activePath } = useActiveWorkspacePath();
  const [scan, setScan] = useState<WorkspaceScanResult | null>(null);
  const [checking, setChecking] = useState(false);

  const runCheck = async (): Promise<void> => {
    if (!activePath) return;
    setChecking(true);
    try {
      setScan(await window.qoder.settings.scanWorkspace(activePath));
    } finally {
      setChecking(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.git')}</h1>

      <div style={cardStyle}>
        <SettingRow title="Branch prefix" desc="Prefix prepended to agent-created branches">
          <input
            className="qv-input"
            style={{ width: 200 }}
            placeholder="qoder/"
            value={settings.git.branchPrefix}
            onChange={(e) => void update({ git: { branchPrefix: e.target.value } })}
          />
        </SettingRow>
        <SettingRow
          title="Always force push"
          desc="Keep disabled unless explicitly needed (blocked on protected branches)"
        >
          <Toggle
            checked={settings.git.alwaysForcePush}
            onChange={(v) => void update({ git: { alwaysForcePush: v } })}
          />
        </SettingRow>
        <div style={{ padding: '14px 18px' }}>
          <div style={{ fontSize: 13.5, fontWeight: 500, marginBottom: 4 }}>Custom commit instructions</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
            Appended to commit-message prompts (e.g. Conventional Commits format, ticket prefix rules)
          </div>
          <textarea
            className="qv-textarea"
            rows={3}
            style={{ width: '100%' }}
            placeholder="Use Conventional Commits (feat:, fix:, chore:) with concise imperative summary."
            value={settings.git.commitInstructions}
            onChange={(e) => void update({ git: { commitInstructions: e.target.value } })}
          />
        </div>
      </div>

      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ ...sectionTitleStyle, marginBottom: 0 }}>Repository status</span>
          <button
            type="button"
            className="qv-btn"
            disabled={!activePath || checking}
            onClick={() => void runCheck()}
          >
            <RefreshCw size={13} /> {checking ? 'Checking…' : 'Check active repo'}
          </button>
        </div>
        <div style={cardStyle}>
          <SettingRow
            title={activePath || 'No workspace selected'}
            desc={
              scan
                ? `Branch: ${scan.gitBranch || '(non-git)'} • Modified entries: ${scan.gitDirtyCount}`
                : 'Click "Check active repo" to inspect current branch and working tree status'
            }
            last
          >
            <span className="qv-btn" style={{ height: 26, fontSize: 12 }}>
              <GitBranch size={13} /> {scan?.gitBranch || 'git'}
            </span>
          </SettingRow>
        </div>
      </div>
    </div>
  );
};

export const WorktreesSettingsPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  const { activePath } = useActiveWorkspacePath();
  const [scan, setScan] = useState<WorkspaceScanResult | null>(null);
  const [scanning, setScanning] = useState(false);

  const wt = settings.worktrees;

  const handleScan = async (): Promise<void> => {
    if (!activePath) return;
    setScanning(true);
    try {
      setScan(await window.qoder.settings.scanWorkspace(activePath));
    } finally {
      setScanning(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.worktrees')}</h1>

      <div style={cardStyle}>
        <SettingRow
          title="Fetch upstream before creating worktrees"
          desc="Ensure newly branched worktrees start from fresh base refs"
        >
          <Toggle
            checked={wt.fetchUpstream}
            onChange={(v) => void update({ worktrees: { fetchUpstream: v } })}
          />
        </SettingRow>
        <SettingRow
          title="Auto-delete idle worktrees"
          desc="Prune ephemeral task worktrees when archived or merged"
        >
          <Toggle
            checked={wt.autoDelete}
            onChange={(v) => void update({ worktrees: { autoDelete: v } })}
          />
        </SettingRow>
        <SettingRow title="Worktree limit" desc="Maximum tracked worktrees per repository (1–50)" last>
          <input
            type="number"
            min={1}
            max={50}
            className="qv-input"
            style={{ width: 84 }}
            value={wt.limit}
            onChange={(e) => {
              const clamped = Math.min(50, Math.max(1, Number(e.target.value) || 15));
              void update({ worktrees: { limit: clamped } });
            }}
          />
        </SettingRow>
      </div>

      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ ...sectionTitleStyle, marginBottom: 0 }}>Detected git worktrees</span>
          <button
            type="button"
            className="qv-btn qv-btn-accent"
            disabled={!activePath || scanning}
            onClick={() => void handleScan()}
          >
            <RefreshCw size={13} /> {scanning ? 'Scanning…' : 'Scan worktrees'}
          </button>
        </div>
        <div style={cardStyle}>
          {!scan ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
              {activePath
                ? `Click "Scan worktrees" to list git worktrees for ${activePath}`
                : 'Select or add a workspace first to scan git worktrees.'}
            </div>
          ) : scan.worktrees.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
              No git worktrees detected in {scan.workspacePath}
            </div>
          ) : (
            scan.worktrees.map((item, idx) => (
              <SettingRow
                key={item.path}
                title={item.branch}
                desc={item.path}
                last={idx === scan.worktrees.length - 1}
              >
                <code style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5, color: 'var(--text-muted)' }}>
                  {item.head || 'HEAD'}
                </code>
              </SettingRow>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export const WorkspaceIndexSettingsPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  const { activePath, workspaceName } = useActiveWorkspacePath();
  const [scan, setScan] = useState<WorkspaceScanResult | null>(null);
  const [scanning, setScanning] = useState(false);

  const handleReindex = async (): Promise<void> => {
    if (!activePath) return;
    setScanning(true);
    try {
      setScan(await window.qoder.settings.scanWorkspace(activePath));
    } finally {
      setScanning(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.workspaceIndex')}</h1>

      <div style={cardStyle}>
        <SettingRow
          title="Enable local workspace index"
          desc="Maintain a fast local symbol and file map for Global Search & codebase context"
          last
        >
          <Toggle
            checked={settings.workspaceIndex.enabled}
            onChange={(v) => void update({ workspaceIndex: { enabled: v } })}
          />
        </SettingRow>
      </div>

      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ ...sectionTitleStyle, marginBottom: 0 }}>Index snapshot ({workspaceName})</span>
          <button
            type="button"
            className="qv-btn qv-btn-accent"
            disabled={!activePath || scanning || !settings.workspaceIndex.enabled}
            onClick={() => void handleReindex()}
          >
            <Database size={13} /> {scanning ? 'Indexing…' : 'Re-index now'}
          </button>
        </div>

        <div style={cardStyle}>
          <SettingRow
            title={activePath || 'No active workspace'}
            desc={
              scan
                ? `Indexed ${scan.indexedFiles} file(s) (${Math.round(scan.totalBytes / 1024)} KB) • Scanned ${new Date(scan.scannedAt).toLocaleTimeString()}`
                : settings.workspaceIndex.enabled
                  ? 'Click "Re-index now" to count local files and refresh index stats'
                  : 'Workspace indexing is currently disabled'
            }
            last
          >
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {scan ? `${scan.indexedFiles} files` : 'Idle'}
            </span>
          </SettingRow>
        </div>
      </div>
    </div>
  );
};

export const CodeSecuritySettingsPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  const { activePath } = useActiveWorkspacePath();
  const pushToast = useAppStore((s) => s.pushToast);
  const [scan, setScan] = useState<WorkspaceScanResult | null>(null);
  const [scanning, setScanning] = useState(false);

  const sec = settings.security.scan;

  const handleScan = async (): Promise<void> => {
    if (!activePath) {
      pushToast('Add or select a workspace folder to scan', 'info');
      return;
    }
    setScanning(true);
    try {
      const res = await window.qoder.settings.scanWorkspace(activePath);
      setScan(res);
      pushToast(
        `Security scan complete: ${res.securityFindings.length} finding(s) across ${res.indexedFiles} file(s)`,
        res.securityFindings.length === 0 ? 'success' : 'info',
      );
    } finally {
      setScanning(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }} data-testid="settings-page-codeSecurity">
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.codeSecurity')}</h1>
          <button type="button" className="qv-btn qv-btn-accent" disabled={scanning} onClick={() => void handleScan()}>
            <ShieldCheck size={14} /> {scanning ? 'Scanning…' : 'Run security scan'}
          </button>
        </div>
        <p style={{ margin: '6px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
          Qoder embeds security into your development workflow with three-tier progressive scanning and automatic fixes.
        </p>
      </div>

      <div>
        <div style={sectionTitleStyle}>Scanning Tiers</div>
        <div style={cardStyle}>
          <SettingRow
            icon={<ShieldCheck size={14} />}
            title={
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <span>Static Check</span>
                <span className="qv-badge-beta">Free</span>
              </span>
            }
            desc="Detect unsafe execution patterns and exposed credentials before agent tool execution"
          >
            <Toggle
              checked={sec.staticCheckEnabled}
              onChange={(v) => void update({ security: { scan: { staticCheckEnabled: v } } })}
            />
          </SettingRow>
          <SettingRow
            icon={<ShieldCheck size={14} />}
            title="Lightweight Scan"
            desc="Fast regex pass for API tokens, eval/new Function, and raw HTML sinks"
          >
            <Toggle
              checked={sec.lightweightScanEnabled}
              onChange={(v) => void update({ security: { scan: { lightweightScanEnabled: v } } })}
            />
          </SettingRow>
          <SettingRow
            icon={<ShieldCheck size={14} />}
            title="Deep Scan"
            desc="Inspect shell execution options and relaxed TLS verification flags"
            last
          >
            <Toggle
              checked={sec.deepScanEnabled}
              onChange={(v) => void update({ security: { scan: { deepScanEnabled: v } } })}
            />
          </SettingRow>
        </div>
      </div>

      {scan && (
        <div>
          <div style={sectionTitleStyle}>Scan report ({scan.securityFindings.length} findings)</div>
          <div style={cardStyle}>
            {scan.securityFindings.length === 0 ? (
              <div style={{ padding: 20, display: 'flex', alignItems: 'center', gap: 8, color: '#73cd94', fontSize: 13 }}>
                <CheckCircle2 size={15} />
                <span>No issues detected across {scan.indexedFiles} scanned files.</span>
              </div>
            ) : (
              scan.securityFindings.map((f, idx) => (
                <SettingRow
                  key={`${f.file}:${f.line}:${f.rule}:${idx}`}
                  title={`${f.rule} (${f.file}:${f.line})`}
                  desc={<code style={{ fontSize: 11.5 }}>{f.preview}</code>}
                  last={idx === scan.securityFindings.length - 1}
                >
                  <span
                    className="qv-badge-beta"
                    style={{
                      background:
                        f.severity === 'high'
                          ? 'rgba(248, 113, 113, 0.16)'
                          : 'rgba(230, 206, 106, 0.16)',
                      color: f.severity === 'high' ? '#fca5a5' : 'var(--accent)',
                    }}
                  >
                    {f.severity}
                  </span>
                </SettingRow>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const SshServersPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);

  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState(22);
  const [user, setUser] = useState('user');
  const [keyPath, setKeyPath] = useState('');

  const servers = settings.remoteSsh.servers ?? [];

  const handleAdd = (): void => {
    if (!host.trim()) return;
    const entry = {
      id: `ssh-${Date.now()}`,
      name: (name.trim() || host.trim()),
      host: host.trim(),
      port: Number.isInteger(port) && port > 0 ? port : 22,
      user: user.trim() || 'user',
      keyPath: keyPath.trim(),
    };
    void update({ remoteSsh: { servers: [...servers, entry] } });
    setName('');
    setHost('');
    setPort(22);
    setKeyPath('');
    pushToast(`Added SSH host ${entry.name}`, 'success');
  };

  const handleImportSsh = async (): Promise<void> => {
    const res = await window.qoder.settings.runImport('ssh');
    pushToast(res.summary, res.ok ? 'success' : 'error');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.sshServers')}</h1>
        <button type="button" className="qv-btn" onClick={() => void handleImportSsh()}>
          <Download size={13} /> Import ~/.ssh/config
        </button>
      </div>

      <div
        style={{
          padding: 14,
          borderRadius: 12,
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-raised)',
          display: 'grid',
          gridTemplateColumns: '1.2fr 1.6fr 80px 1fr 1.4fr auto',
          gap: 8,
          alignItems: 'center',
        }}
      >
        <input className="qv-input" placeholder="Alias" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="qv-input" placeholder="host.example.com" value={host} onChange={(e) => setHost(e.target.value)} />
        <input
          type="number"
          className="qv-input"
          placeholder="22"
          value={port}
          onChange={(e) => setPort(Number(e.target.value) || 22)}
        />
        <input className="qv-input" placeholder="user" value={user} onChange={(e) => setUser(e.target.value)} />
        <input className="qv-input" placeholder="~/.ssh/id_ed25519" value={keyPath} onChange={(e) => setKeyPath(e.target.value)} />
        <button type="button" className="qv-btn qv-btn-accent" onClick={handleAdd}>
          <Plus size={14} /> Add
        </button>
      </div>

      <div style={cardStyle}>
        {servers.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)' }}>
            No SSH servers configured
          </div>
        ) : (
          servers.map((srv, idx) => (
            <SettingRow
              key={srv.id}
              title={
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Server size={14} style={{ color: 'var(--accent)' }} />
                  <span>{srv.name || srv.host}</span>
                </span>
              }
              desc={`${srv.user}@${srv.host}:${srv.port}${srv.keyPath ? ` • key: ${srv.keyPath}` : ''}`}
              last={idx === servers.length - 1}
            >
              <button
                type="button"
                className="qv-btn"
                onClick={() =>
                  void update({
                    remoteSsh: { servers: servers.filter((x) => x.id !== srv.id) },
                  })
                }
              >
                <Trash2 size={13} /> {t('common.delete')}
              </button>
            </SettingRow>
          ))
        )}
      </div>
    </div>
  );
};

export const MobileSettingsPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.mobile')}</h1>
      <div style={cardStyle}>
        <SettingRow
          title={
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Smartphone size={14} />
              <span>Mobile remote control</span>
            </span>
          }
          desc="Disabled by default in local-only Qoder (vibe): no remote relay or cloud push tunnel is exposed."
          last
        >
          <Toggle
            checked={settings.mobile.remoteControl}
            onChange={(v) => void update({ mobile: { remoteControl: v } })}
          />
        </SettingRow>
      </div>
    </div>
  );
};

export const RemoteDevicesSettingsPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.remoteDevices')}</h1>
      <div style={cardStyle}>
        <SettingRow
          title={
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Laptop size={14} />
              <span>Allow incoming local device pairing</span>
            </span>
          }
          desc="When enabled, allows explicit peer pairing over local LAN without cloud authentication."
          last
        >
          <Toggle
            checked={settings.remoteDevices.allowConnections}
            onChange={(v) => void update({ remoteDevices: { allowConnections: v } })}
          />
        </SettingRow>
      </div>
    </div>
  );
};

export const CloudSettingsPanel: React.FC = () => {
  const { t } = useTranslation();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.cloud')}</h1>
      <div style={cardStyle}>
        <SettingRow
          title="Qoder Cloud Sync"
          desc="Intentionally offline per product isolation rules (docs/10): all chats, memories, API keys, and workspace scans remain 100% local on this machine."
          last
        >
          <span className="qv-btn" style={{ height: 28, color: 'var(--text-muted)' }}>
            <Globe size={14} /> Local only
          </span>
        </SettingRow>
      </div>
    </div>
  );
};
