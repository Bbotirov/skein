import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  CheckCircle2,
  Search,
  Terminal,
  Wifi,
  XCircle,
} from 'lucide-react';
import type { NetworkCheckItem, ProxyStatusDto } from '../../shared/ipc';
import { validateProxyUrl } from '../../proxy';
import type { SkillDescriptor } from '../../shared/knowledge';
import { McpConnectorsPanel } from '../components/McpConnectorsPanel';
import { Toggle } from '../components/Toggle';
import { useAppStore } from '../store/appStore';
import { WebSearchSettingsSection } from './WebSearchSettingsSection';
import { cardStyle, sectionTitleStyle, SettingRow, type SettingsPanelProps } from './SettingsPrimitives';
import { Select } from '../components/ui/Select';

export const NetworkSettingsPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const [checks, setChecks] = useState<NetworkCheckItem[]>([]);
  const [running, setRunning] = useState(false);

  const proxy = settings.network.proxy;
  const [proxyStatus, setProxyStatus] = useState<ProxyStatusDto | null>(null);
  const [restartingEngine, setRestartingEngine] = useState(false);
  const proxyUrlError = proxy.mode === 'manual' ? validateProxyUrl(proxy.url) : null;

  useEffect(() => {
    if (!window.qoder?.settings?.proxyStatus) return undefined;
    // the debounced settings save lands first, then the main process applies it
    const timer = setTimeout(() => void window.qoder.settings.proxyStatus().then(setProxyStatus).catch(() => undefined), 450);
    return () => clearTimeout(timer);
  }, [proxy.mode, proxy.url]);

  const restartEngine = async () => {
    setRestartingEngine(true);
    try {
      await window.qoder.engine.restart();
      setProxyStatus(await window.qoder.settings.proxyStatus());
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setRestartingEngine(false);
    }
  };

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
        <div style={sectionTitleStyle}>{t('s25.proxy.title')}</div>
        <div style={cardStyle}>
          <SettingRow
            title="Proxy mode"
            desc={t('s25.proxy.modeDesc')}
          >
            <Select
              className="qv-select"
              data-testid="network-proxy-mode"
              value={proxy.mode}
              onChange={(e) => void update({ network: { proxy: { mode: e.target.value } } })}
            >
              <option value="system">System proxy</option>
              <option value="manual">Manual proxy</option>
              <option value="off">Off (Direct)</option>
            </Select>
          </SettingRow>

          <SettingRow
            title="Proxy server URL"
            desc="HTTP or SOCKS5 endpoint, e.g. http://127.0.0.1:7890"
            last
          >
            <input
              className="qv-input"
              data-testid="network-proxy-url"
              aria-invalid={proxyUrlError ? true : undefined}
              style={{ width: 260, ...(proxyUrlError && proxy.url ? { borderColor: 'var(--danger-soft)' } : {}) }}
              disabled={proxy.mode !== 'manual'}
              placeholder="http://127.0.0.1:7890"
              value={proxy.url}
              onChange={(e) => void update({ network: { proxy: { url: e.target.value } } })}
            />
          </SettingRow>
        </div>
        <div
          data-testid="network-proxy-status"
          data-electron={proxyStatus?.electron ?? ''}
          data-restart={proxyStatus ? String(proxyStatus.engineRestartNeeded) : ''}
          role="status"
          style={{ fontSize: 12, marginTop: 8, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', color: proxyUrlError ? 'var(--danger-soft)' : 'var(--text-muted)' }}
        >
          {proxyUrlError ? (
            <span>{t('s25.proxy.invalid', { error: proxyUrlError })}</span>
          ) : proxyStatus ? (
            <span>
              {t('s25.proxy.applied', {
                target: proxyStatus.electron === 'direct' ? t('s25.proxy.direct') : proxyStatus.electron === 'system' ? t('s25.proxy.system') : proxyStatus.electron,
              })}
            </span>
          ) : null}
          {proxyStatus?.engineRestartNeeded && !proxyUrlError && (
            <>
              <span>{t('s25.proxy.engineRestart')}</span>
              <button type="button" className="qv-btn" data-testid="network-proxy-restart" disabled={restartingEngine} onClick={() => void restartEngine()}>
                {t('s25.statusPill.restart')}
              </button>
            </>
          )}
        </div>
      </div>

      <WebSearchSettingsSection />

      <div data-testid="settings-images">
        <div style={sectionTitleStyle}>{t('settings.images.title')}</div>
        <div style={cardStyle}>
          <SettingRow title={t('settings.images.searchProvider')} desc={t('settings.images.searchProviderDesc')}>
            <Select
              className="qv-select"
              data-testid="settings-image-search-provider"
              value={settings.media.imageSearch.provider}
              onChange={(e) => void update({ media: { imageSearch: { provider: e.target.value } } })}
            >
              <option value="auto">{t('settings.images.auto')}</option>
              <option value="duckduckgo">DuckDuckGo</option>
              <option value="brave">Brave Search (BRAVE_SEARCH_API_KEY)</option>
              <option value="serpapi">SerpAPI (SERPAPI_API_KEY)</option>
            </Select>
          </SettingRow>
          <SettingRow title={t('settings.images.genProvider')} desc={t('settings.images.genProviderDesc')}>
            <Select
              className="qv-select"
              data-testid="settings-image-gen-provider"
              value={settings.media.imageGen.provider}
              onChange={(e) => void update({ media: { imageGen: { provider: e.target.value } } })}
            >
              <option value="auto">{t('settings.images.auto')}</option>
              <option value="openai">OpenAI-compatible (SKEIN_IMAGE_GEN_API_KEY / OPENAI_API_KEY)</option>
              <option value="nvidia">NVIDIA NIM SDXL (NVIDIA_API_KEY)</option>
              <option value="a1111">Stable Diffusion WebUI (local)</option>
              <option value="comfyui">ComfyUI (local)</option>
              <option value="none">{t('settings.images.off')}</option>
            </Select>
          </SettingRow>
          <SettingRow title={t('settings.images.baseUrl')} desc={t('settings.images.baseUrlDesc')}>
            <input
              className="qv-input"
              data-testid="settings-image-gen-base-url"
              style={{ width: 280 }}
              placeholder="https://api.openai.com/v1"
              defaultValue={settings.media.imageGen.baseUrl}
              onBlur={(e) => void update({ media: { imageGen: { baseUrl: e.target.value.trim() } } })}
            />
          </SettingRow>
          <SettingRow title={t('settings.images.model')} desc={t('settings.images.modelDesc')} last>
            <input
              className="qv-input"
              data-testid="settings-image-gen-model"
              style={{ width: 280 }}
              defaultValue={settings.media.imageGen.model}
              onBlur={(e) => void update({ media: { imageGen: { model: e.target.value.trim() } } })}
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
                    color: item.ok ? 'var(--ok)' : 'var(--danger-soft)',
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
];

const BUILTIN_COMMANDS = [
  { cmd: '/plan', desc: 'Switch turn into structured planning workflow' },
  { cmd: '/compact', desc: 'Summarize conversation history to save context window' },
  { cmd: '/memory', desc: 'Search or write local Goose memory blocks' },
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
              aria-pressed={tab === k}
              onClick={() => setTab(k)}
            >
              {t(`extensionsUi.tabs.${k}`)}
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
              placeholder={t('extensionsUi.filterPlaceholder', { tab: t(`extensionsUi.tabs.${tab}`) })}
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
                <Terminal size={12} /> {t('extensionsUi.slashBadge')}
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
              {t('extensionsUi.importFolder')}
            </button>
            <button
              type="button"
              className="qv-btn"
              onClick={() => void window.qoder.knowledge.openSkillsDir()}
            >
              {t('extensionsUi.openSkillsFolder')}
            </button>
          </div>
          {skills.filter((s) => `${s.name} ${s.pack} ${s.description}`.toLowerCase().includes(q)).length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
              {t('extensionsUi.noSkillsMatch')}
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
