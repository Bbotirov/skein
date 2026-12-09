import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Anchor,
  Bell,
  BellRing,
  ChevronDown,
  FolderOpen,
  HelpCircle,
  Moon,
  Play,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sun,
  Terminal,
  Trash2,
} from 'lucide-react';
import qoduck1 from '../../../resources/branding/Qoduck01-Dwn546pz.webp';
import qoduck2 from '../../../resources/branding/Qoduck02-D2T2IjPH.webp';
import qoduck3 from '../../../resources/branding/Qoduck03-CaD-CBFW.webp';
import qoduck4 from '../../../resources/branding/Qoduck04-C0t6fpyv.webp';
import type { HookHistoryEntryDto, HookSingleResultDto } from '../../shared/ipc';
import type { AppLanguage, HookEventName, ThemeMode, ThemeName } from '../../shared/settings';
import type { SafeProviderView } from '../../shared/models';
import type { SettingsPageId } from '../store/appStore';
import { useAppStore } from '../store/appStore';
import { useSettingsStore } from '../store/settingsStore';
import { useSessionStore } from '../store/sessionStore';
import { Toggle } from '../components/Toggle';
import { PROVIDER_PRESETS } from '../../shared/models';
import { DesktopPetSettingsPanel } from './DesktopPetSettingsPanel';
import { ComputerUseSettingsPanel } from './ComputerUseSettingsPanel';
import { AgentsSettingsPanel, MemoryAndRulesPanel } from './KnowledgeSettingsPanels';
import { cardStyle, SettingRow } from './SettingsPrimitives';
import { TaskRuntimeSettingsPanel } from './TaskRuntimeSettingsPanel';
import {
  KeyboardShortcutsPanel,
  MyAttentionSettingsPanel,
  VoiceSettingsPanel,
} from './VoiceAndAttentionPanels';
import {
  AgentTeamSettingsPanel,
  DataImportSettingsPanel,
  ExtensionManagementPanel,
  NetworkSettingsPanel,
} from './DataImportAndNetworkPanels';
import {
  CloudSettingsPanel,
  CodeSecuritySettingsPanel,
  GitSettingsPanel,
  MobileSettingsPanel,
  RemoteDevicesSettingsPanel,
  SshServersPanel,
  WorkspaceIndexSettingsPanel,
  WorktreesSettingsPanel,
} from './CodingAndDevicesPanels';

const ThemePreviewCard: React.FC<{
  theme: ThemeName;
  label: string;
  selected: boolean;
  mode: ThemeMode;
  onSelect: () => void;
}> = ({ theme, label, selected, mode, onSelect }) => {
  const palette: Record<ThemeName, { darkBg: string; lightBg: string; accent: string; cardDark: string; cardLight: string }> = {
    forest: { darkBg: '#191B1A', lightBg: '#F2F4F2', accent: '#4D9C61', cardDark: '#212622', cardLight: '#FFFFFF' },
    mint: { darkBg: '#0B110E', lightBg: '#E6F5F0', accent: '#62C9A8', cardDark: '#151E1A', cardLight: '#F9FBF9' },
    bee: { darkBg: '#10110E', lightBg: '#F3F4EA', accent: '#E6CE6A', cardDark: '#1D1F1A', cardLight: '#FFFFFF' },
    parchment: { darkBg: '#151310', lightBg: '#F1F0ED', accent: '#E08A68', cardDark: '#201C18', cardLight: '#FBFBFA' },
  };
  const c = palette[theme];
  const bg = mode === 'dark' ? c.darkBg : c.lightBg;
  const card = mode === 'dark' ? c.cardDark : c.cardLight;

  return (
    <button type="button" onClick={onSelect} style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div
        style={{
          height: 82,
          borderRadius: 10,
          background: bg,
          border: selected ? `1.5px solid ${c.accent}` : '1px solid var(--border-default)',
          padding: 10,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          position: 'relative',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ width: '58%', height: 6, borderRadius: 3, background: c.accent }} />
          <div
            style={{
              width: 12,
              height: 12,
              borderRadius: 9999,
              border: selected ? `3.5px solid ${c.accent}` : '1.5px solid var(--border-strong)',
              background: selected ? (mode === 'dark' ? '#10110E' : '#FFFFFF') : 'transparent',
            }}
          />
        </div>
        <div
          style={{
            borderRadius: 6,
            background: card,
            padding: 6,
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <div style={{ width: '70%', height: 4, borderRadius: 2, background: 'rgba(137,135,122,0.55)' }} />
          <div style={{ width: '48%', height: 4, borderRadius: 2, background: 'rgba(137,135,122,0.35)' }} />
        </div>
      </div>
      <span style={{ fontSize: 12.5, fontWeight: selected ? 600 : 400, color: selected ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
        {label}
      </span>
    </button>
  );
};

const HOOK_EVENT_DOCS: Array<{ event: HookEventName; desc: string }> = [
  { event: 'SessionStart', desc: 'When a new task starts' },
  { event: 'SessionEnd', desc: 'When a task ends' },
  { event: 'UserPromptSubmit', desc: 'When the user submits a prompt' },
  { event: 'PreToolUse', desc: 'Before a tool runs' },
  { event: 'PostToolUse', desc: 'After a tool succeeds' },
  { event: 'PostToolUseFailure', desc: 'After a tool fails' },
  { event: 'PermissionRequest', desc: 'When permission is requested' },
  { event: 'Stop', desc: 'Before the Agent ends its response' },
  { event: 'StopFailure', desc: 'When the life cycle stops due to failure' },
];

const HooksSettingsPanel: React.FC<{
  settings: ReturnType<typeof useSettingsStore.getState>['settings'];
  update: ReturnType<typeof useSettingsStore.getState>['update'];
}> = ({ settings, update }) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const activeCwd = workspaces.find((w) => w.id === activeWorkspaceId)?.path;

  const [hookEvent, setHookEvent] = useState<HookEventName>('PreToolUse');
  const [newHookCmd, setNewHookCmd] = useState('');
  const [hookShell, setHookShell] = useState<'powershell' | 'cmd' | 'bash' | 'pwsh'>('powershell');
  const [hookTimeout, setHookTimeout] = useState(10);
  const [history, setHistory] = useState<HookHistoryEntryDto[]>([]);
  const [lastTest, setLastTest] = useState<HookSingleResultDto | null>(null);
  const [testingKey, setTestingKey] = useState<string | null>(null);

  const loadHistory = async (): Promise<void> => {
    if (!window.qoder?.hooks) return;
    try {
      setHistory(await window.qoder.hooks.history());
    } catch {
      // Ignore outside Electron IPC
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const totalCount = HOOK_EVENT_DOCS.reduce(
    (acc, item) => acc + (settings.hooks[item.event]?.reduce((sum, g) => sum + (g.hooks?.length ?? 0), 0) ?? 0),
    0,
  );

  const handleTest = async (
    key: string,
    ev: HookEventName,
    cmd: string,
    shell: 'powershell' | 'cmd' | 'bash' | 'pwsh',
    timeout: number,
  ): Promise<void> => {
    if (!window.qoder?.hooks) return;
    setTestingKey(key);
    try {
      const res = await window.qoder.hooks.test({
        event: ev,
        command: cmd,
        shell,
        timeout,
        cwd: activeCwd,
      });
      setLastTest(res);
      pushToast(
        `Hook ${ev}: ${res.decision.toUpperCase()} (${res.durationMs}ms)${res.reason ? ` — ${res.reason}` : ''}`,
        res.decision === 'block' ? 'info' : res.ok ? 'success' : 'error',
      );
      await loadHistory();
    } finally {
      setTestingKey(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }} data-testid="settings-page-hooks">
      <div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.hooks')}</h1>
        <p style={{ margin: '6px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
          Review hook configuration and issues, and check that automated actions, file access, and network connections are safe before use.
        </p>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 13.5, fontWeight: 600 }}>Configured hooks</span>
          <span
            style={{
              fontSize: 11,
              fontWeight: 500,
              padding: '1px 6px',
              borderRadius: 5,
              background: 'var(--bg-elevated)',
              color: 'var(--text-muted)',
            }}
          >
            {totalCount}
          </span>
        </div>
        <button type="button" className="titlebar-icon-btn" title="Refresh hook log" onClick={() => void loadHistory()}>
          <RefreshCw size={14} />
        </button>
      </div>

      <div
        style={{
          ...cardStyle,
          padding: 14,
          display: 'grid',
          gridTemplateColumns: '170px 1fr 120px 80px auto',
          gap: 8,
          alignItems: 'center',
        }}
      >
        <select
          className="qv-select"
          value={hookEvent}
          onChange={(e) => setHookEvent(e.target.value as HookEventName)}
        >
          {HOOK_EVENT_DOCS.map((item) => (
            <option key={item.event} value={item.event}>
              {item.event}
            </option>
          ))}
        </select>
        <input
          className="qv-input"
          placeholder={`Shell command for ${hookEvent}…`}
          value={newHookCmd}
          onChange={(e) => setNewHookCmd(e.target.value)}
        />
        <select
          className="qv-select"
          value={hookShell}
          onChange={(e) => setHookShell(e.target.value as 'powershell' | 'cmd' | 'bash' | 'pwsh')}
        >
          <option value="powershell">PowerShell</option>
          <option value="pwsh">pwsh</option>
          <option value="cmd">cmd</option>
          <option value="bash">bash</option>
        </select>
        <input
          type="number"
          min={1}
          max={120}
          className="qv-input"
          title="Timeout (sec)"
          value={hookTimeout}
          onChange={(e) => setHookTimeout(Math.max(1, Number(e.target.value) || 10))}
        />
        <button
          type="button"
          className="qv-btn qv-btn-accent"
          style={{ whiteSpace: 'nowrap' }}
          onClick={() => {
            if (!newHookCmd.trim()) return;
            const existing = settings.hooks[hookEvent] ?? [];
            void update({
              hooks: {
                [hookEvent]: [
                  ...existing,
                  {
                    hooks: [
                      {
                        type: 'command',
                        command: newHookCmd.trim(),
                        shell: hookShell,
                        timeout: hookTimeout,
                        enabled: true,
                      },
                    ],
                  },
                ],
              },
            });
            setNewHookCmd('');
          }}
        >
          <Plus size={14} /> Add Hook
        </button>
      </div>

      {lastTest && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 10,
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-raised)',
            fontSize: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <div style={{ fontWeight: 600 }}>
            Last test ({lastTest.event}): decision = <code>{lastTest.decision}</code> · exit {String(lastTest.exitCode)} · {lastTest.durationMs}ms
          </div>
          {lastTest.stdout && (
            <code style={{ color: 'var(--text-muted)', whiteSpace: 'pre-wrap' }}>{lastTest.stdout}</code>
          )}
          {lastTest.stderr && (
            <code style={{ color: '#fca5a5', whiteSpace: 'pre-wrap' }}>{lastTest.stderr}</code>
          )}
        </div>
      )}

      <div style={cardStyle}>
        {HOOK_EVENT_DOCS.map((item, idx) => {
          const ev = item.event;
          const entries = settings.hooks[ev] ?? [];
          const count = entries.reduce((sum, g) => sum + (g.hooks?.length ?? 0), 0);
          return (
            <SettingRow
              key={ev}
              icon={<Anchor size={14} />}
              title={
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span>{ev}</span>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 500,
                      padding: '1px 6px',
                      borderRadius: 5,
                      background: 'var(--bg-elevated)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    {count}
                  </span>
                </span>
              }
              desc={
                <div>
                  <div>{item.desc}</div>
                  {entries.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                      {entries.map((matcherGroup, gIdx) =>
                        matcherGroup.hooks.map((h, hIdx) => {
                          const testId = `${ev}-${gIdx}-${hIdx}`;
                          return (
                            <div
                              key={testId}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                                padding: '6px 10px',
                                borderRadius: 8,
                                background: 'var(--bg-app)',
                                border: '1px solid var(--border-subtle)',
                              }}
                            >
                              <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                <code style={{ fontSize: 11.5 }}>{h.command}</code>
                                <span style={{ fontSize: 11, color: 'var(--text-faint)', marginLeft: 8 }}>
                                  ({h.shell}, {h.timeout}s)
                                </span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                                <button
                                  type="button"
                                  className="qv-btn"
                                  style={{ height: 24, padding: '0 8px', fontSize: 11.5 }}
                                  disabled={testingKey === testId}
                                  onClick={() => void handleTest(testId, ev, h.command, h.shell, h.timeout)}
                                >
                                  <Play size={11} /> {testingKey === testId ? 'Testing…' : 'Test'}
                                </button>
                                <Toggle
                                  checked={h.enabled}
                                  onChange={(enabledNext) => {
                                    const nextGroups = entries.map((grp, gi) =>
                                      gi !== gIdx
                                        ? grp
                                        : {
                                            ...grp,
                                            hooks: grp.hooks.map((hk, hi) =>
                                              hi === hIdx ? { ...hk, enabled: enabledNext } : hk,
                                            ),
                                          },
                                    );
                                    void update({ hooks: { [ev]: nextGroups } });
                                  }}
                                />
                                <button
                                  type="button"
                                  className="qv-btn"
                                  style={{ height: 24, padding: '0 6px' }}
                                  onClick={() => {
                                    const nextGroups = entries
                                      .map((grp, gi) =>
                                        gi !== gIdx
                                          ? grp
                                          : { ...grp, hooks: grp.hooks.filter((_hk, hi) => hi !== hIdx) },
                                      )
                                      .filter((grp) => grp.hooks.length > 0);
                                    void update({ hooks: { [ev]: nextGroups } });
                                  }}
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </div>
                          );
                        }),
                      )}
                    </div>
                  )}
                </div>
              }
              last={idx === HOOK_EVENT_DOCS.length - 1}
            >
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {count === 0 ? 'Idle' : `${count} active`}
              </span>
            </SettingRow>
          );
        })}
      </div>

      {history.length > 0 && (
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Recent hook executions</div>
          <div style={cardStyle}>
            {history.slice(0, 5).map((entry, idx, arr) => (
              <SettingRow
                key={entry.id}
                title={`${entry.event} → ${entry.decision}`}
                desc={`${entry.shell} (${entry.durationMs}ms)${entry.reason ? ` · ${entry.reason}` : ''}`}
                last={idx === arr.length - 1}
              >
                <span style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>
                  {new Date(entry.timestamp).toLocaleTimeString()}
                </span>
              </SettingRow>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const SettingsPageContent: React.FC<{ page: SettingsPageId }> = ({ page }) => {
  const { t } = useTranslation();
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  const reset = useSettingsStore((s) => s.reset);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const pushToast = useAppStore((s) => s.pushToast);

  const tasks = useSessionStore((s) => s.tasks);
  const unarchiveTask = useSessionStore((s) => s.unarchiveTask);
  const clearArchivedTasks = useSessionStore((s) => s.clearArchivedTasks);

  const [safeProviders, setSafeProviders] = useState<SafeProviderView[]>([]);

  useEffect(() => {
    if (page !== 'models') return;
    void window.qoder.models
      .list()
      .then((res) => setSafeProviders(res.providers))
      .catch(() => undefined);
  }, [page, settings.model.providers]);

  if (page === 'general') {
    const g = settings.general;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.general.title')}</h1>

        <div>
          <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>{t('settings.general.notifications')}</div>
          <div style={cardStyle}>
            <SettingRow
              icon={<Bell size={14} />}
              title={t('settings.general.turnCompletion')}
              desc={t('settings.general.turnCompletionDesc')}
            >
              <select
                className="qv-select"
                value={g.notifications.turnCompletion}
                onChange={(e) => void update({ general: { notifications: { turnCompletion: e.target.value } } })}
              >
                <option value="onlyWhenUnfocused">{t('settings.general.onlyWhenUnfocused')}</option>
                <option value="always">{t('settings.general.always')}</option>
                <option value="never">{t('settings.general.never')}</option>
              </select>
            </SettingRow>
            <SettingRow
              icon={<ShieldCheck size={14} />}
              title={t('settings.general.permissionRequest')}
              desc={t('settings.general.permissionRequestDesc')}
            >
              <Toggle
                checked={g.notifications.permissionRequest}
                onChange={(v) => void update({ general: { notifications: { permissionRequest: v } } })}
              />
            </SettingRow>
            <SettingRow
              icon={<HelpCircle size={14} />}
              title={t('settings.general.waitingForAnswer')}
              desc={t('settings.general.waitingForAnswerDesc')}
            >
              <Toggle
                checked={g.notifications.waitingForAnswer}
                onChange={(v) => void update({ general: { notifications: { waitingForAnswer: v } } })}
              />
            </SettingRow>
            <SettingRow
              icon={<BellRing size={14} />}
              title={t('settings.general.qbotMessage')}
              desc={t('settings.general.qbotMessageDesc')}
              last
            >
              <Toggle
                checked={g.notifications.qbotMessage}
                onChange={(v) => void update({ general: { notifications: { qbotMessage: v } } })}
              />
            </SettingRow>
          </div>
        </div>

        <div>
          <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>{t('settings.general.privacy')}</div>
          <div style={cardStyle}>
            <SettingRow
              icon={<Shield size={14} />}
              title={t('settings.general.dataSharing')}
              desc={t('settings.general.dataSharingDesc')}
              last
            >
              <span className="qv-btn" style={{ height: 28, color: 'var(--text-muted)' }}>
                {t('common.off')}
              </span>
            </SettingRow>
          </div>
        </div>

        <div>
          <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>{t('settings.general.localData')}</div>
          <div style={cardStyle}>
            <SettingRow
              icon={<FolderOpen size={14} />}
              title={t('settings.general.dataLocation')}
              desc={g.localData.dataLocation || '~/.qoder-vibe'}
            >
              <button type="button" className="qv-btn" onClick={() => void window.qoder.app.openDataDir()}>
                <FolderOpen size={14} /> {t('settings.general.openFolder')}
              </button>
            </SettingRow>
            <SettingRow
              icon={<FolderOpen size={14} />}
              title={t('settings.general.newTaskFileLocation')}
              desc={g.newTaskFileLocation || '~/Documents/Qoder-vibe'}
            >
              <button
                type="button"
                className="qv-btn"
                onClick={async () => {
                  const picked = await window.qoder.workspace.pickFolder();
                  if (picked) void update({ general: { newTaskFileLocation: picked } });
                }}
              >
                {t('common.edit')}
              </button>
            </SettingRow>
            <SettingRow title={t('settings.general.onWindowClose')}>
              <select
                className="qv-select"
                value={g.tray.onWindowClose}
                onChange={(e) => void update({ general: { tray: { onWindowClose: e.target.value } } })}
              >
                <option value="quit">{t('settings.general.quitApp')}</option>
                <option value="minimizeToTray">{t('settings.general.minimizeToTray')}</option>
              </select>
            </SettingRow>
            <SettingRow
              icon={<Terminal size={14} />}
              title={t('settings.general.vimMode')}
              desc={t('settings.general.vimModeDesc')}
              last
            >
              <Toggle checked={g.vimMode} onChange={(v) => void update({ general: { vimMode: v } })} />
            </SettingRow>
          </div>
        </div>
      </div>
    );
  }

  if (page === 'appearance') {
    const a = settings.appearance;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.appearance.title')}</h1>
        <div style={{ fontSize: 13.5, fontWeight: 600 }}>{t('settings.appearance.interfaceStyle')}</div>

        <div style={cardStyle}>
          <div style={{ padding: '14px 18px', borderBottom: '1px dashed var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 500 }}>{t('settings.appearance.themeMode')}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('settings.appearance.themeModeDesc')}</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="qv-btn"
                  onClick={() => void update({ appearance: { themeMode: a.themeMode === 'dark' ? 'light' : 'dark' } })}
                >
                  {a.themeMode === 'dark' ? <Moon size={14} /> : <Sun size={14} />}
                  <span>{a.themeMode === 'dark' ? t('settings.appearance.dark') : t('settings.appearance.light')}</span>
                  <ChevronDown size={13} style={{ color: 'var(--text-muted)' }} />
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
              {(['forest', 'mint', 'bee', 'parchment'] as ThemeName[]).map((themeKey) => (
                <ThemePreviewCard
                  key={themeKey}
                  theme={themeKey}
                  label={t(`settings.appearance.themes.${themeKey}`)}
                  selected={a.theme === themeKey}
                  mode={a.themeMode}
                  onSelect={() => void update({ appearance: { theme: themeKey } })}
                />
              ))}
            </div>
          </div>

          <SettingRow title={t('settings.appearance.terminalTheme')} desc={t('settings.appearance.terminalThemeDesc')}>
            <select
              className="qv-select"
              value={a.terminalTheme}
              onChange={(e) => void update({ appearance: { terminalTheme: e.target.value } })}
            >
              <option value="follow">{t('settings.appearance.followTheme')}</option>
              <option value="dark">{t('settings.appearance.dark')}</option>
              <option value="light">{t('settings.appearance.light')}</option>
            </select>
          </SettingRow>

          <SettingRow title={t('settings.appearance.language')} desc={t('settings.appearance.languageDesc')}>
            <select
              className="qv-select"
              value={a.language}
              onChange={(e) => void update({ appearance: { language: e.target.value as AppLanguage } })}
            >
              <option value="en">English</option>
              <option value="ru">Русский</option>
            </select>
          </SettingRow>

          <SettingRow title={t('settings.appearance.fontStyle')} desc={t('settings.appearance.fontStyleDesc')}>
            <select
              className="qv-select"
              value={a.fontStyle}
              onChange={(e) => void update({ appearance: { fontStyle: e.target.value } })}
            >
              <option value="sans">Sans</option>
              <option value="serif">Serif</option>
              <option value="mono">Mono</option>
            </select>
          </SettingRow>

          <SettingRow title={t('settings.appearance.textSize')} desc={t('settings.appearance.textSizeDesc')}>
            <select
              className="qv-select"
              value={a.textSize}
              onChange={(e) => void update({ appearance: { textSize: e.target.value } })}
            >
              <option value="small">Small</option>
              <option value="medium">Medium</option>
              <option value="large">Large</option>
            </select>
          </SettingRow>

          <SettingRow title={t('settings.appearance.contentWidth')} desc={t('settings.appearance.contentWidthDesc')}>
            <select
              className="qv-select"
              value={a.contentWidth}
              onChange={(e) => void update({ appearance: { contentWidth: e.target.value } })}
            >
              <option value="standard">Standard</option>
              <option value="wide">Wide</option>
              <option value="fluid">Fluid</option>
            </select>
          </SettingRow>

          <SettingRow title={t('settings.appearance.fileIcons')} desc={t('settings.appearance.fileIconsDesc')} last>
            <select
              className="qv-select"
              value={a.fileIcons}
              onChange={(e) => void update({ appearance: { fileIcons: e.target.value } })}
            >
              <option value="qoder">Qoder</option>
              <option value="seti">Seti</option>
            </select>
          </SettingRow>
        </div>
      </div>
    );
  }

  if (page === 'models') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.models.title')}</h1>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
              {t('settings.models.subtitle')}
            </p>
          </div>
          <button
            type="button"
            className="qv-btn qv-btn-accent"
            onClick={() => setOpenModal('addModel')}
          >
            {t('settings.models.addModel')}
          </button>
        </div>

        {safeProviders.length === 0 ? (
          <div style={{ ...cardStyle, padding: '44px 24px', textAlign: 'center', color: 'var(--text-muted)' }}>
            {t('settings.models.emptyPreparing')}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {safeProviders.map((p) => {
              const preset = PROVIDER_PRESETS.find((x) => x.id === p.presetId);
              return (
                <div key={p.id} style={{ ...cardStyle, padding: '14px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ width: 9, height: 9, borderRadius: 9999, background: preset?.color ?? '#73CD94' }} />
                      <span style={{ fontSize: 14, fontWeight: 600 }}>{p.label}</span>
                      {p.maskedKey ? (
                        <code style={{ fontSize: 11.5, color: 'var(--text-muted)', background: 'var(--bg-app)', padding: '1px 6px', borderRadius: 5 }}>
                          {p.maskedKey}
                        </code>
                      ) : (
                        <span
                          style={{
                            fontSize: 11,
                            color: 'var(--text-muted)',
                            background: 'var(--bg-app)',
                            border: '1px solid var(--border-subtle)',
                            padding: '1px 6px',
                            borderRadius: 5,
                          }}
                        >
                          {t('settings.models.noKeyBadge')}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                      {p.protocol} · {p.baseUrl} · {p.models.join(', ')}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="qv-btn"
                      onClick={async () => {
                        const res = await window.qoder.models.validateProvider(p.id);
                        pushToast(res.message, res.ok ? 'success' : 'error');
                      }}
                    >
                      {t('common.test')}
                    </button>
                    <button
                      type="button"
                      className="qv-btn"
                      onClick={async () => {
                        await window.qoder.models.deleteProvider(p.id);
                        const next = await window.qoder.models.list();
                        setSafeProviders(next.providers);
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (page === 'profile') {
    const profileAvatars = [
      { id: 'qoduck-01', label: 'Qoduck Classic', src: qoduck1 },
      { id: 'qoduck-02', label: 'Qoduck Calm', src: qoduck2 },
      { id: 'qoduck-03', label: 'Qoduck Focus', src: qoduck3 },
      { id: 'qoduck-04', label: 'Qoduck Spark', src: qoduck4 },
    ];
    const currentAvatar =
      profileAvatars.find((item) => item.id === settings.profile.avatarId) ?? profileAvatars[0];

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }} data-testid="settings-page-profile">
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.profile')}</h1>

        <div
          style={{
            ...cardStyle,
            padding: '16px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: 9999,
                background: 'var(--bg-app)',
                border: '2px solid var(--accent)',
                display: 'grid',
                placeItems: 'center',
                overflow: 'hidden',
                flexShrink: 0,
              }}
            >
              <img
                src={currentAvatar.src}
                alt={currentAvatar.label}
                style={{ width: '84%', height: '84%', objectFit: 'contain' }}
              />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 16, fontWeight: 600 }}>
                  {settings.profile.displayName || 'Bbotirov'}
                </span>
                <span className="qv-badge-beta">Local profile</span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                Standalone desktop profile · stored atomically in ~/.qoder-vibe/settings.json
              </div>
            </div>
          </div>
          <span className="qv-btn" style={{ height: 28, fontSize: 12, color: 'var(--text-muted)' }}>
            <ShieldCheck size={14} /> 100% Local
          </span>
        </div>

        <div style={cardStyle}>
          <SettingRow title="Avatar" desc="Displayed in left rail, profile header, and local transcripts">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {profileAvatars.map((item) => {
                const selected = currentAvatar.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.label}
                    aria-label={item.label}
                    onClick={() => void update({ profile: { avatarId: item.id } })}
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 9999,
                      background: 'var(--bg-app)',
                      border: selected
                        ? '2px solid var(--accent)'
                        : '1px solid var(--border-default)',
                      display: 'grid',
                      placeItems: 'center',
                      overflow: 'hidden',
                    }}
                  >
                    <img
                      src={item.src}
                      alt={item.label}
                      style={{ width: '82%', height: '82%', objectFit: 'contain' }}
                    />
                  </button>
                );
              })}
            </div>
          </SettingRow>
          <SettingRow title="Display Name" desc="Local profile name (stored in settings.json)">
            <input
              className="qv-input"
              value={settings.profile.displayName}
              onChange={(e) => void update({ profile: { displayName: e.target.value } })}
            />
          </SettingRow>
          <SettingRow title="Reset all settings" desc="Restore factory defaults for local Qoder (vibe)" last>
            <button type="button" className="qv-btn" onClick={() => void reset()}>
              {t('common.resetDefaults')}
            </button>
          </SettingRow>
        </div>
      </div>
    );
  }

  if (page === 'desktopPet') {
    return <DesktopPetSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'memory') {
    const sessState = useSessionStore.getState();
    const activeWsCwd = sessState.workspaces.find((w) => w.id === sessState.activeWorkspaceId)?.path;
    const activeTaskCwd = sessState.tasks.find((x) => x.id === sessState.activeTaskId)?.cwd;
    return <MemoryAndRulesPanel settings={settings} update={update} activeCwd={activeWsCwd ?? activeTaskCwd} />;
  }

  if (page === 'agent') {
    return <AgentsSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'extensionManagement') {
    const workspaces = useSessionStore.getState().workspaces;
    const activeWsId = useSessionStore.getState().activeWorkspaceId;
    const activeCwd = workspaces.find((w) => w.id === activeWsId)?.path;
    return <ExtensionManagementPanel settings={settings} update={update} activeCwd={activeCwd} />;
  }

  if (page === 'computerUse') {
    return <ComputerUseSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'hooks') {
    return <HooksSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'archived') {
    const archived = tasks.filter((x) => x.archived);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.archived')}</h1>
          {archived.length > 0 && (
            <button type="button" className="qv-btn" onClick={clearArchivedTasks}>
              <Trash2 size={14} /> {t('common.clearAll')}
            </button>
          )}
        </div>
        <div style={cardStyle}>
          {archived.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)' }}>No archived tasks</div>
          ) : (
            archived.map((item, idx) => (
              <SettingRow key={item.id} title={item.title} desc={item.updatedAt} last={idx === archived.length - 1}>
                <button type="button" className="qv-btn" onClick={() => unarchiveTask(item.id)}>
                  {t('common.unarchive')}
                </button>
              </SettingRow>
            ))
          )}
        </div>
      </div>
    );
  }

  if (page === 'experiments') {
    const exp = settings.experiments;
    const items: Array<[keyof typeof exp, string]> = [
      ['recoverableSideTasks', 'Recoverable side tasks'],
      ['multiLevelDelegation', 'Allow multi-level delegation'],
      ['quickNote', 'Quick Note'],
      ['responseAnnotations', 'Response annotations'],
      ['workspaceActions', 'Workspace Actions'],
      ['recordingNote', 'Recording Note'],
      ['voiceDiscussion', 'Voice Discussion'],
    ];
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.experiments')}</h1>
        <div style={cardStyle}>
          {items.map(([key, label], idx) => (
            <SettingRow key={key} title={label} last={idx === items.length - 1}>
              <Toggle
                checked={Boolean(exp[key])}
                onChange={(v) => void update({ experiments: { [key]: v } })}
              />
            </SettingRow>
          ))}
        </div>
      </div>
    );
  }

  if (page === 'taskRuntime') {
    return <TaskRuntimeSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'myAttention') {
    return <MyAttentionSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'voice') {
    return <VoiceSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'dataImport') {
    return <DataImportSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'builtinBrowser') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.builtinBrowser')}</h1>
        <div style={cardStyle}>
          <SettingRow
            title="Use built-in browser for terminal links"
            desc="Open URLs clicked in terminal logs or tool outputs inside the Qoder (vibe) workbench"
            last
          >
            <Toggle
              checked={settings.inAppBrowser.useForTerminalLinks}
              onChange={(v) => void update({ inAppBrowser: { useForTerminalLinks: v } })}
            />
          </SettingRow>
        </div>
      </div>
    );
  }

  if (page === 'network') {
    return <NetworkSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'agentTeam') {
    return <AgentTeamSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'git') {
    return <GitSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'sshServers') {
    return <SshServersPanel settings={settings} update={update} />;
  }

  if (page === 'keyboardShortcuts') {
    return <KeyboardShortcutsPanel settings={settings} update={update} />;
  }

  if (page === 'mobile') {
    return <MobileSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'remoteDevices') {
    return <RemoteDevicesSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'cloud') {
    return <CloudSettingsPanel />;
  }

  if (page === 'worktrees') {
    return <WorktreesSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'workspaceIndex') {
    return <WorkspaceIndexSettingsPanel settings={settings} update={update} />;
  }

  if (page === 'codeSecurity') {
    return <CodeSecuritySettingsPanel settings={settings} update={update} />;
  }

  return null;
};
