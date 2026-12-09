import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  Archive,
  CheckCircle2,
  Download,
  FileSearch,
  FolderUp,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Terminal,
  Trash2,
  Users,
  Wifi,
  XCircle,
} from 'lucide-react';
import type { ImportRunResult, ImportSourceSummary, NetworkCheckItem } from '../../shared/ipc';
import type { SkillDescriptor } from '../../shared/knowledge';
import { McpConnectorsPanel } from '../components/McpConnectorsPanel';
import { Toggle } from '../components/Toggle';
import { useAppStore } from '../store/appStore';
import { cardStyle, sectionTitleStyle, SettingRow, type SettingsPanelProps } from './SettingsPrimitives';

export const DataImportSettingsPanel: React.FC<SettingsPanelProps> = () => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);

  const [sources, setSources] = useState<ImportSourceSummary[]>([]);
  const [scanning, setScanning] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [customPath, setCustomPath] = useState('');
  const [lastResult, setLastResult] = useState<ImportRunResult | null>(null);

  const scan = async (): Promise<void> => {
    setScanning(true);
    try {
      const list = await window.qoder.settings.scanImportSources();
      setSources(list);
    } catch (err) {
      pushToast(`Import scan failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    void scan();
  }, []);

  const handleImport = async (source: 'qoder' | 'codex' | 'ssh' | 'file', pathOverride?: string): Promise<void> => {
    setImportingId(source);
    try {
      const res = await window.qoder.settings.runImport(source, pathOverride);
      setLastResult(res);
      pushToast(res.summary, res.ok ? 'success' : 'error');
      await scan();
    } catch (err) {
      pushToast(`Import failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setImportingId(null);
    }
  };

  const handlePickCustomFile = async (): Promise<void> => {
    const picked = await window.qoder.settings.pickImportFile();
    if (!picked) return;
    setCustomPath(picked);
    await handleImport('file', picked);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }} data-testid="settings-page-dataImport">
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.dataImport')}</h1>
          <button
            type="button"
            style={{
              height: 28,
              fontSize: 12.5,
              color: 'var(--text-muted)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
            onClick={() => void scan()}
            disabled={scanning}
          >
            <RefreshCw size={13} /> {scanning ? 'Scanning…' : 'Rescan sources'}
          </button>
        </div>
        <p style={{ margin: '6px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
          Import new content from other apps. This does not set up ongoing sync or change data in the source app.
        </p>
      </div>

      <div
        style={{
          padding: '12px 16px',
          borderRadius: 10,
          border: '1px solid var(--border-subtle)',
          background: 'rgba(230, 206, 106, 0.08)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          fontSize: 12.5,
          color: 'var(--text-primary)',
        }}
      >
        <ShieldAlert size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
        <span>
          Read-only import: source directories are never modified, and API keys, OAuth tokens, cookies, and passwords are automatically stripped.
        </span>
      </div>

      <div>
        <div style={sectionTitleStyle}>Detected local tools</div>
        <div style={cardStyle}>
          {sources.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
              {scanning ? 'Scanning home directory…' : 'No detected sources yet'}
            </div>
          ) : (
            sources.map((src, idx) => (
              <SettingRow
                key={src.id}
                title={src.name}
                desc={
                  <span>
                    <span style={{ display: 'block' }}>{src.details}</span>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--text-faint)' }}>
                      {src.path}
                    </span>
                  </span>
                }
                last={idx === sources.length - 1}
              >
                <button
                  type="button"
                  className="qv-btn"
                  disabled={!src.exists || importingId !== null}
                  onClick={() => void handleImport(src.id)}
                >
                  <Download size={13} />
                  {importingId === src.id ? 'Importing…' : src.exists ? 'Import data' : 'Not found'}
                </button>
              </SettingRow>
            ))
          )}
        </div>
      </div>

      <div>
        <div style={sectionTitleStyle}>Import from custom settings JSON</div>
        <div style={cardStyle}>
          <div style={{ padding: '14px 18px', display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              className="qv-input"
              style={{ flex: 1 }}
              placeholder="Path to settings.json export file..."
              value={customPath}
              onChange={(e) => setCustomPath(e.target.value)}
            />
            <button type="button" className="qv-btn" onClick={() => void handlePickCustomFile()}>
              <FileSearch size={14} /> Browse…
            </button>
            <button
              type="button"
              className="qv-btn qv-btn-accent"
              disabled={!customPath.trim() || importingId !== null}
              onClick={() => void handleImport('file', customPath.trim())}
            >
              <FolderUp size={14} /> Import file
            </button>
          </div>
        </div>
      </div>

      {lastResult && (
        <div
          style={{
            padding: 16,
            borderRadius: 12,
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-raised)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            fontSize: 12.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            {lastResult.ok ? (
              <CheckCircle2 size={15} style={{ color: '#73cd94' }} />
            ) : (
              <XCircle size={15} style={{ color: '#f87171' }} />
            )}
            <span>{lastResult.summary}</span>
          </div>
          {lastResult.importedKeys.length > 0 && (
            <div style={{ color: 'var(--text-muted)' }}>
              Imported sections: <code>{lastResult.importedKeys.join(', ')}</code>
            </div>
          )}
          {lastResult.skippedSecretKeys.length > 0 && (
            <div style={{ color: 'var(--text-muted)' }}>
              Stripped secrets (never copied): <code>{lastResult.skippedSecretKeys.join(', ')}</code>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const NetworkSettingsPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const [checks, setChecks] = useState<NetworkCheckItem[]>([]);
  const [running, setRunning] = useState(false);

  const proxy = settings.network.proxy;

  const handleTest = async (): Promise<void> => {
    setRunning(true);
    try {
      const res = await window.qoder.settings.runNetworkDiagnostics();
      setChecks(res);
      const passed = res.filter((c) => c.ok).length;
      pushToast(`Network diagnostics finished (${passed}/${res.length} passed)`, passed === res.length ? 'success' : 'info');
    } catch (err) {
      pushToast(`Diagnostics failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.network')}</h1>

      <div>
        <div style={sectionTitleStyle}>HTTP Proxy (live Electron session)</div>
        <div style={cardStyle}>
          <SettingRow
            title="Proxy mode"
            desc="Applies immediately to Electron defaultSession and outbound BYOK / MCP requests"
          >
            <select
              className="qv-select"
              value={proxy.mode}
              onChange={(e) => void update({ network: { proxy: { mode: e.target.value } } })}
            >
              <option value="system">System proxy</option>
              <option value="manual">Manual proxy</option>
              <option value="off">Off (Direct)</option>
            </select>
          </SettingRow>

          <SettingRow
            title="Proxy server URL"
            desc="HTTP or SOCKS5 endpoint, e.g. http://127.0.0.1:7890"
            last
          >
            <input
              className="qv-input"
              style={{ width: 260 }}
              disabled={proxy.mode !== 'manual'}
              placeholder="http://127.0.0.1:7890"
              value={proxy.url}
              onChange={(e) => void update({ network: { proxy: { url: e.target.value } } })}
            />
          </SettingRow>
        </div>
      </div>

      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ ...sectionTitleStyle, marginBottom: 0 }}>Connection diagnostics</span>
          <button type="button" className="qv-btn qv-btn-accent" onClick={() => void handleTest()} disabled={running}>
            <Activity size={13} /> {running ? 'Testing…' : 'Run network test'}
          </button>
        </div>

        <div style={cardStyle}>
          {checks.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
              <Wifi size={18} />
              <span>Run diagnostics to verify DNS resolution, HTTPS endpoints, and proxy connectivity.</span>
            </div>
          ) : (
            checks.map((item, idx) => (
              <SettingRow
                key={item.id}
                title={item.label}
                desc={`${item.target} — ${item.message}`}
                last={idx === checks.length - 1}
              >
                <span
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: 11.5,
                    color: item.ok ? '#73cd94' : '#f87171',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  {item.ok ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                  {item.latencyMs}ms
                </span>
              </SettingRow>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

interface BuiltinPluginDef {
  id: string;
  name: string;
  description: string;
  badge: string;
}

const BUILTIN_PLUGINS: BuiltinPluginDef[] = [
  { id: 'local-fs', name: 'Workspace Filesystem', description: 'Read, Edit, Write, Glob, and Grep tools', badge: 'Core' },
  { id: 'git-tools', name: 'Git & Worktrees', description: 'Status, diff, commit helpers, and worktree inspection', badge: 'Core' },
  { id: 'computer-use', name: 'Windows Computer Use & AppShot', description: 'Screen capture, UIA tree, and native window actions', badge: 'Native' },
  { id: 'voice-notes', name: 'Voice & Dictation', description: 'Push-to-talk speech capture and Recording Notes', badge: 'Local' },
];

const BUILTIN_COMMANDS = [
  { cmd: '/plan', desc: 'Switch turn into structured planning workflow' },
  { cmd: '/compact', desc: 'Summarize conversation history to save context window' },
  { cmd: '/memory', desc: 'Search or write local memory notes (~/.qoder-vibe/memory)' },
  { cmd: '/skill', desc: 'Load a SKILL.md procedure into active turn context' },
  { cmd: '/subagent', desc: 'Spawn an isolated sidechain worker with its own prompt' },
  { cmd: '/computer', desc: 'Invoke Windows Computer Use inspection & actions' },
];

export const ExtensionManagementPanel: React.FC<
  SettingsPanelProps & { activeCwd?: string }
> = ({ settings, update, activeCwd }) => {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'plugins' | 'commands' | 'skills' | 'connectors'>('plugins');
  const [search, setSearch] = useState('');
  const [skills, setSkills] = useState<SkillDescriptor[]>([]);

  useEffect(() => {
    void window.qoder.knowledge
      .listSkills(activeCwd)
      .then(setSkills)
      .catch(() => undefined);
  }, [activeCwd]);

  const q = search.trim().toLowerCase();
  const pluginEnabled = (id: string): boolean => settings.enabledPlugins?.[id] !== false;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.extensionManagement')}</h1>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 6 }}>
          {(['plugins', 'commands', 'skills', 'connectors'] as const).map((k) => (
            <button
              key={k}
              type="button"
              className={tab === k ? 'qv-btn qv-btn-accent' : 'qv-btn'}
              onClick={() => setTab(k)}
            >
              {k.charAt(0).toUpperCase() + k.slice(1)}
            </button>
          ))}
        </div>

        {tab !== 'connectors' && (
          <div style={{ position: 'relative', minWidth: 220 }}>
            <Search
              size={13}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
              }}
            />
            <input
              className="qv-input"
              style={{ width: '100%', paddingLeft: 30 }}
              placeholder={`Filter ${tab}...`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        )}
      </div>

      {tab === 'plugins' && (
        <div style={cardStyle}>
          {BUILTIN_PLUGINS.filter((p) => `${p.name} ${p.description}`.toLowerCase().includes(q)).map((plugin, idx, arr) => (
            <SettingRow
              key={plugin.id}
              title={
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span>{plugin.name}</span>
                  <span className="qv-badge-beta">{plugin.badge}</span>
                </span>
              }
              desc={plugin.description}
              last={idx === arr.length - 1}
            >
              <Toggle
                checked={pluginEnabled(plugin.id)}
                onChange={(v) => void update({ enabledPlugins: { [plugin.id]: v } })}
              />
            </SettingRow>
          ))}
        </div>
      )}

      {tab === 'commands' && (
        <div style={cardStyle}>
          {BUILTIN_COMMANDS.filter((c) => `${c.cmd} ${c.desc}`.toLowerCase().includes(q)).map((c, idx, arr) => (
            <SettingRow key={c.cmd} title={c.cmd} desc={c.desc} last={idx === arr.length - 1}>
              <span className="qv-btn" style={{ height: 24, fontSize: 11.5 }}>
                <Terminal size={12} /> Slash
              </span>
            </SettingRow>
          ))}
        </div>
      )}

      {tab === 'skills' && (
        <div style={cardStyle}>
          <div style={{ display: 'flex', gap: 8, padding: '10px 14px', borderBottom: '1px solid var(--border-subtle)' }}>
            <button
              type="button"
              className="qv-btn"
              onClick={async () => {
                const res = await window.qoder.knowledge.importSkillsFolder(undefined, activeCwd);
                setSkills(res.skills);
              }}
            >
              Import folder
            </button>
            <button
              type="button"
              className="qv-btn"
              onClick={() => void window.qoder.knowledge.openSkillsDir()}
            >
              Open skills folder
            </button>
          </div>
          {skills.filter((s) => `${s.name} ${s.pack} ${s.description}`.toLowerCase().includes(q)).length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
              No skills match filter
            </div>
          ) : (
            skills
              .filter((s) => `${s.name} ${s.pack} ${s.description}`.toLowerCase().includes(q))
              .map((skill, idx, arr) => (
                <SettingRow
                  key={`${skill.source}:${skill.slug}`}
                  title={`${skill.name} (${skill.pack})`}
                  desc={skill.description}
                  last={idx === arr.length - 1}
                >
                  <Toggle
                    checked={skill.enabled}
                    onChange={async (v) => {
                      const next = await window.qoder.knowledge.setSkillEnabled(skill.slug, v, activeCwd);
                      setSkills(next);
                    }}
                  />
                </SettingRow>
              ))
          )}
        </div>
      )}

      {tab === 'connectors' && <McpConnectorsPanel activeCwd={activeCwd} />}
    </div>
  );
};

export const AgentTeamSettingsPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const teams = settings.agentTeams ?? [];

  const [tab, setTab] = useState<'active' | 'archived'>('active');
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [leadRole, setLeadRole] = useState('Architect');
  const [membersRaw, setMembersRaw] = useState('Engineer, Reviewer');

  const filtered = teams.filter((team) => team.status === tab);

  const handleCreate = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!name.trim()) return;
    const members = membersRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const nextTeam = {
      id: `team-${Date.now()}`,
      name: name.trim(),
      description: desc.trim() || 'Custom multi-agent execution crew.',
      leadRole: leadRole.trim() || 'Architect',
      members: members.length > 0 ? members : ['Worker'],
      status: 'active' as const,
      createdAt: new Date().toISOString(),
    };
    void update({ agentTeams: [...teams, nextTeam] });
    setName('');
    setDesc('');
    setShowCreate(false);
    setTab('active');
    pushToast(`Created team "${nextTeam.name}"`, 'success');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.agentTeam')}</h1>
          <span className="qv-badge-beta">{t('common.beta')}</span>
        </div>
        <button type="button" className="qv-btn qv-btn-accent" onClick={() => setShowCreate((v) => !v)}>
          <Plus size={14} /> Create team
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreate}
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
          <div style={{ fontSize: 13.5, fontWeight: 600 }}>New Agent Team</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="qv-input"
              style={{ flex: 2 }}
              placeholder="Team name (e.g. Release QA Crew)"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <input
              className="qv-input"
              style={{ flex: 1 }}
              placeholder="Lead role"
              value={leadRole}
              onChange={(e) => setLeadRole(e.target.value)}
            />
          </div>
          <input
            className="qv-input"
            placeholder="Role summary / mission"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
          />
          <input
            className="qv-input"
            placeholder="Comma-separated member roles (e.g. Planner, Coder, Tester)"
            value={membersRaw}
            onChange={(e) => setMembersRaw(e.target.value)}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="qv-btn" onClick={() => setShowCreate(false)}>
              Cancel
            </button>
            <button type="submit" className="qv-btn qv-btn-accent">
              Save team
            </button>
          </div>
        </form>
      )}

      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          className={tab === 'active' ? 'qv-btn qv-btn-accent' : 'qv-btn'}
          onClick={() => setTab('active')}
        >
          Current ({teams.filter((x) => x.status === 'active').length})
        </button>
        <button
          type="button"
          className={tab === 'archived' ? 'qv-btn qv-btn-accent' : 'qv-btn'}
          onClick={() => setTab('archived')}
        >
          Archived ({teams.filter((x) => x.status === 'archived').length})
        </button>
      </div>

      <div style={cardStyle}>
        {filtered.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)' }}>
            No {tab} agent teams
          </div>
        ) : (
          filtered.map((team, idx) => (
            <SettingRow
              key={team.id}
              title={
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Users size={14} style={{ color: 'var(--accent)' }} />
                  <span>{team.name}</span>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>
                    Lead: {team.leadRole}
                  </span>
                </span>
              }
              desc={
                <div>
                  <div>{team.description}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                    {team.members.map((m) => (
                      <span
                        key={m}
                        style={{
                          fontSize: 11,
                          padding: '2px 7px',
                          borderRadius: 999,
                          background: 'var(--bg-app)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        {m}
                      </span>
                    ))}
                  </div>
                </div>
              }
              last={idx === filtered.length - 1}
            >
              <button
                type="button"
                className="qv-btn"
                title={team.status === 'active' ? 'Archive team' : 'Restore team'}
                onClick={() => {
                  const next = teams.map((item) =>
                    item.id === team.id
                      ? { ...item, status: team.status === 'active' ? ('archived' as const) : ('active' as const) }
                      : item,
                  );
                  void update({ agentTeams: next });
                }}
              >
                {team.status === 'active' ? <Archive size={13} /> : <RotateCcw size={13} />}
              </button>
              <button
                type="button"
                className="qv-btn"
                title="Delete team"
                onClick={() => void update({ agentTeams: teams.filter((item) => item.id !== team.id) })}
              >
                <Trash2 size={13} />
              </button>
            </SettingRow>
          ))
        )}
      </div>
    </div>
  );
};
