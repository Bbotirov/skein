import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Search,
  FolderPlus,
  X,
  Hash,
  Folder,
  FileText,
  Laptop,
  Terminal,
  Code2,
  Cpu,
  Globe,
  Database,
  Layers,
  Box,
  Sparkles,
  Wrench,
  BookOpen,
  FlaskConical,
} from 'lucide-react';
import type { AutomationScheduleType } from '../../../shared/automations';
import { extractDroppedPaths, hasWorkspaceDropTransfer } from '../../../shared/dnd';
import type { ModelDescriptor } from '../../../shared/models';
import type { SearchHit } from '../../../shared/session';
import { useAppStore } from '../../store/appStore';
import { useSessionStore } from '../../store/sessionStore';
import { useSettingsStore } from '../../store/settingsStore';
import { Toggle } from '../Toggle';
import { ManageModelsModal } from './ManageModelsModal';
import { AddModelModal } from './AddModelModal';

const WORKSPACE_COLORS = [
  '#E6CE6A', '#73CD94', '#3B81E9', '#EC5B56', '#F472B6', '#A78BFA', '#F59E0B', '#14B8A6',
  '#5EBCFF', '#C1BFB1', '#D8DEE9', '#F04E6E', '#615CED', '#8E6FF7', '#62C9A8', '#E08A68',
];

const WORKSPACE_ICONS = [
  { id: 'folder', Icon: Folder },
  { id: 'terminal', Icon: Terminal },
  { id: 'code', Icon: Code2 },
  { id: 'cpu', Icon: Cpu },
  { id: 'globe', Icon: Globe },
  { id: 'database', Icon: Database },
  { id: 'layers', Icon: Layers },
  { id: 'box', Icon: Box },
  { id: 'sparkles', Icon: Sparkles },
  { id: 'wrench', Icon: Wrench },
  { id: 'book', Icon: BookOpen },
  { id: 'flask', Icon: FlaskConical },
] as const;

const kbdStyle: React.CSSProperties = {
  background: 'var(--bg-elevated)',
  border: '1px solid var(--border-subtle)',
  borderRadius: 4,
  padding: '1px 5px',
  fontSize: 10.5,
  fontFamily: 'inherit',
  color: 'var(--text-secondary)',
};

export const CoreModals: React.FC = () => {
  const { t } = useTranslation();
  const openModal = useAppStore((s) => s.openModal);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const navigate = useAppStore((s) => s.navigate);
  const pushToast = useAppStore((s) => s.pushToast);

  const workspaces = useSessionStore((s) => s.workspaces);
  const addWorkspace = useSessionStore((s) => s.addWorkspace);
  const tasks = useSessionStore((s) => s.tasks);
  const setActiveTaskId = useSessionStore((s) => s.setActiveTaskId);
  const quickNotesText = useSessionStore((s) => s.quickNotesText);
  const setQuickNotesText = useSessionStore((s) => s.setQuickNotesText);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const selectedModelId = useSessionStore((s) => s.selectedModelId);
  const defaultModelId = useSettingsStore((s) => s.settings.model.defaultModelId);

  // Global search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchTab, setSearchTab] = useState<'all' | 'chats' | 'files'>('all');
  const [searchIdx, setSearchIdx] = useState(0);
  const [remoteHits, setRemoteHits] = useState<SearchHit[]>([]);

  // New workspace state
  const [wsPath, setWsPath] = useState('');
  const [wsName, setWsName] = useState('');
  const [wsIcon, setWsIcon] = useState('folder');
  const [wsColor, setWsColor] = useState(WORKSPACE_COLORS[0]);
  const [wsIndex, setWsIndex] = useState(true);
  const [wsDropOver, setWsDropOver] = useState(false);

  // Create automation state
  const [autoName, setAutoName] = useState('');
  const [autoPrompt, setAutoPrompt] = useState('#Objective\nWhat should Qoder complete on this schedule?\n#Context\nWho is this work for? What constraints matter?\n#Steps\n1. ...\n2. ...');
  const [autoScheduleType, setAutoScheduleType] = useState<AutomationScheduleType>('daily');
  const [autoTime, setAutoTime] = useState('09:00');
  const [autoWeekday, setAutoWeekday] = useState(1);
  const [autoCronExpr, setAutoCronExpr] = useState('0 9 * * 1-5');
  const [autoRunAt, setAutoRunAt] = useState('');
  const [autoInterval, setAutoInterval] = useState(5);
  const autoTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
  const [autoWorkspaceId, setAutoWorkspaceId] = useState('');
  const [autoModelId, setAutoModelId] = useState('');
  const [autoModels, setAutoModels] = useState<ModelDescriptor[]>([]);
  const [autoExpire, setAutoExpire] = useState(false);
  const [autoExpiresAt, setAutoExpiresAt] = useState('');
  const [autoMerged, setAutoMerged] = useState(true);
  const [autoAuth, setAutoAuth] = useState(true);

  // App info for About
  const [appInfo, setAppInfo] = useState<{ version: string; electronVersion: string; nodeVersion: string; dataDir: string } | null>(null);

  useEffect(() => {
    if (openModal === 'about') {
      void window.qoder.app.getInfo().then(setAppInfo).catch(() => undefined);
    }
    if (openModal === 'globalSearch') {
      setSearchIdx(0);
    }
    if (openModal === 'createAutomation') {
      setAutoWorkspaceId(activeWorkspaceId || workspaces[0]?.id || '');
      setAutoModelId(selectedModelId || defaultModelId);
      void window.qoder?.models
        ?.list()
        .then((res) => setAutoModels(res.models))
        .catch(() => undefined);
    }
  }, [openModal, activeWorkspaceId, workspaces, selectedModelId, defaultModelId]);

  useEffect(() => {
    if (openModal === 'none') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenModal('none');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openModal, setOpenModal]);

  useEffect(() => {
    if (openModal !== 'globalSearch') return;
    if (window.qoder?.sessions?.search) {
      void window.qoder.sessions
        .search(searchQuery)
        .then(setRemoteHits)
        .catch(() => undefined);
    } else {
      const q = searchQuery.trim().toLowerCase();
      setRemoteHits(
        tasks
          .filter((x) => !x.archived && (!q || x.title.toLowerCase().includes(q)))
          .map((x) => ({
            kind: 'chat' as const,
            id: x.id,
            title: x.title,
            subtitle: x.cwd || 'No workspace',
            sessionId: x.id,
          })),
      );
    }
  }, [openModal, searchQuery, tasks]);

  const searchResults = remoteHits.filter((hit) =>
    searchTab === 'all' ? true : searchTab === 'chats' ? hit.kind === 'chat' : hit.kind === 'file',
  );

  if (openModal === 'none') return null;

  if (openModal === 'globalSearch') {
    return (
      <div className="modal-backdrop" onClick={() => setOpenModal('none')}>
        <div
          className="modal-card"
          style={{ width: 640, maxWidth: '92vw' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--border-subtle)' }}>
            <Search size={16} style={{ color: 'var(--text-muted)' }} />
            <input
              autoFocus
              style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', fontSize: 14 }}
              placeholder={t('views.searchPlaceholder')}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSearchIdx((i) => Math.min(searchResults.length - 1, i + 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSearchIdx((i) => Math.max(0, i - 1));
                } else if (e.key === 'Enter' && searchResults[searchIdx]) {
                  const chosen = searchResults[searchIdx];
                  if (chosen.kind === 'chat' && chosen.sessionId) {
                    setActiveTaskId(chosen.sessionId);
                    navigate('chat', { taskId: chosen.sessionId });
                  } else if (chosen.filePath) {
                    void navigator.clipboard.writeText(chosen.filePath);
                    pushToast(`Copied file path: ${chosen.title}`);
                  }
                  setOpenModal('none');
                }
              }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 16px', fontSize: 11.5, color: 'var(--text-muted)' }}>
            <span>{t('nav.recentTasks')}</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <kbd style={kbdStyle}>↑</kbd>
              <kbd style={kbdStyle}>↓</kbd>
              <span>{t('dialogs.searchSelect')}</span>
              <kbd style={kbdStyle}>Enter</kbd>
              <span>{t('dialogs.searchOpen')}</span>
              <kbd style={kbdStyle}>Esc</kbd>
              <span>{t('dialogs.searchClose')}</span>
            </span>
          </div>

          <div style={{ maxHeight: 340, overflowY: 'auto', padding: '0 8px 8px' }}>
            {searchResults.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className="task-row"
                data-active={idx === searchIdx}
                style={{ width: '100%', height: 34, padding: '0 10px' }}
                onClick={() => {
                  if (item.kind === 'chat' && item.sessionId) {
                    setActiveTaskId(item.sessionId);
                    navigate('chat', { taskId: item.sessionId });
                  } else if (item.filePath) {
                    void navigator.clipboard.writeText(item.filePath);
                    pushToast(`Copied file path: ${item.title}`);
                  }
                  setOpenModal('none');
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  {item.kind === 'chat' ? (
                    <span
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: 9999,
                        background: 'var(--bg-elevated)',
                        display: 'grid',
                        placeItems: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Hash size={12} style={{ color: 'var(--text-muted)' }} />
                    </span>
                  ) : (
                    <FileText size={13} style={{ color: 'var(--accent)' }} />
                  )}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</span>
                </span>
                <span style={{ fontSize: 11.5, color: 'var(--text-faint)', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 240, whiteSpace: 'nowrap' }}>
                  {item.subtitle}
                </span>
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8, padding: '8px 14px', borderTop: '1px solid var(--border-subtle)' }}>
            {(['all', 'chats', 'files'] as const).map((tabKey) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => setSearchTab(tabKey)}
                style={{
                  padding: '3px 10px',
                  borderRadius: 6,
                  fontSize: 12,
                  background: searchTab === tabKey ? 'var(--bg-active)' : 'transparent',
                  color: searchTab === tabKey ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {t(`views.tab${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)}`)}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (openModal === 'newWorkspace') {
    return (
      <div className="modal-backdrop" onClick={() => setOpenModal('none')}>
        <div
          className="modal-card"
          style={{ width: 520, maxWidth: '92vw', padding: 20, gap: 14, background: 'var(--bg-modal-outer)' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{t('dialogs.newWorkspace')}</h2>
            <button type="button" className="titlebar-icon-btn" onClick={() => setOpenModal('none')}><X size={16} /></button>
          </div>

          <div
            style={{
              background: 'var(--bg-settings-card)',
              borderRadius: 10,
              padding: 16,
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 12.5, fontWeight: 500 }}>{t('dialogs.fileLocation')}</div>
              <div
                className="qv-input"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  color: 'var(--text-secondary)',
                }}
              >
                <Laptop size={14} style={{ color: 'var(--text-muted)' }} />
                <span>{t('dialogs.thisComputer')}</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 12.5, fontWeight: 500 }}>{t('dialogs.sourceFolders')}</div>
              <button
                type="button"
                data-testid="new-workspace-drop-zone"
                data-drag-over={wsDropOver ? 'true' : 'false'}
                className="qv-drop-zone"
                onClick={async () => {
                  const picked = await window.qoder.workspace.pickFolder();
                  if (picked) {
                    setWsPath(picked);
                    if (!wsName) setWsName(picked.split(/[\\/]/).pop() || 'workspace');
                  }
                }}
                onDragOver={(e) => {
                  if (!hasWorkspaceDropTransfer(e.dataTransfer?.types)) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                  setWsDropOver(true);
                }}
                onDragLeave={() => setWsDropOver(false)}
                onDrop={async (e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setWsDropOver(false);
                  if (!e.dataTransfer) return;
                  const dropped = extractDroppedPaths(e.dataTransfer, (f) =>
                    window.qoder?.dnd?.getPathForFile?.(f) ?? '',
                  );
                  if (dropped.length === 0) {
                    pushToast('Drop a folder from Explorer', 'error');
                    return;
                  }
                  const res = await window.qoder.workspace.validatePath(dropped[0]);
                  if (!res.ok || !res.resolvedPath) {
                    pushToast(res.message || 'Only existing folders can be added as workspaces', 'error');
                    return;
                  }
                  setWsPath(res.resolvedPath);
                  if (!wsName) setWsName(res.name || 'workspace');
                }}
                style={{
                  height: 76,
                  borderRadius: 10,
                  border: wsDropOver ? '1.5px dashed var(--accent)' : '1px dashed var(--border-strong)',
                  background: wsDropOver ? 'var(--accent-dim)' : 'var(--bg-raised)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  color: wsPath ? 'var(--text-primary)' : 'var(--text-muted)',
                  fontSize: 12.5,
                  padding: '0 12px',
                }}
              >
                <FolderPlus size={16} />
                <span>{wsPath || t('dialogs.pickFolderHint')}</span>
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 12.5, fontWeight: 500 }}>{t('dialogs.workspaceName')}</div>
              <input
                className="qv-input"
                placeholder={t('dialogs.workspaceNamePlaceholder')}
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 12.5, fontWeight: 500 }}>{t('dialogs.workspaceIcon')}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {WORKSPACE_ICONS.map(({ id, Icon }) => {
                  const active = wsIcon === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setWsIcon(id)}
                      aria-label={`Workspace icon ${id}`}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 7,
                        background: active ? 'var(--bg-active)' : 'var(--bg-raised)',
                        border: active ? '1.5px solid var(--accent)' : '1px solid var(--border-default)',
                        color: active ? 'var(--accent)' : 'var(--text-muted)',
                        display: 'grid',
                        placeItems: 'center',
                      }}
                    >
                      <Icon size={14} />
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 12.5, fontWeight: 500 }}>{t('dialogs.workspaceColor')}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {WORKSPACE_COLORS.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => setWsColor(col)}
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 7,
                      background: 'var(--bg-raised)',
                      border: wsColor === col ? '2px solid var(--accent)' : '1px solid var(--border-default)',
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    <span style={{ width: 12, height: 12, borderRadius: 9999, background: col }} />
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 500 }}>{t('dialogs.workspaceIndex')}</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('dialogs.workspaceIndexDesc')}</div>
              </div>
              <Toggle checked={wsIndex} onChange={setWsIndex} />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className="qv-btn"
              style={{ background: 'transparent', borderColor: 'transparent' }}
              onClick={() => setOpenModal('none')}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="qv-btn qv-btn-accent"
              disabled={!wsName.trim() || !wsPath.trim()}
              onClick={async () => {
                await addWorkspace({
                  name: wsName.trim(),
                  path: wsPath.trim(),
                  icon: wsIcon,
                  color: wsColor,
                  indexed: wsIndex,
                });
                setOpenModal('none');
              }}
            >
              {t('common.create')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (openModal === 'createAutomation') {
    const chosenWs = workspaces.find((w) => w.id === autoWorkspaceId) ?? null;
    return (
      <div className="modal-backdrop" onClick={() => setOpenModal('none')}>
        <div
          className="modal-card"
          style={{ width: 800, maxWidth: '94vw', padding: 20, gap: 16, background: 'var(--bg-modal-outer)' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{t('dialogs.createAutomation')}</h2>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('dialogs.createAutomationDesc')}</div>
            </div>
            <button type="button" className="titlebar-icon-btn" onClick={() => setOpenModal('none')}><X size={16} /></button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 18 }}>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                background: 'var(--bg-settings-card)',
                borderRadius: 10,
                padding: 12,
                border: '1px solid var(--border-subtle)',
              }}
            >
              <input
                className="qv-input"
                data-testid="automation-name-input"
                placeholder={t('dialogs.automationNamePlaceholder')}
                value={autoName}
                onChange={(e) => setAutoName(e.target.value)}
              />
              <textarea
                className="qv-textarea"
                rows={10}
                data-testid="automation-prompt-input"
                style={{ padding: 12, resize: 'none', flex: 1 }}
                value={autoPrompt}
                onChange={(e) => setAutoPrompt(e.target.value)}
              />
              <div style={{ display: 'flex', gap: 8 }}>
                <select
                  className="qv-select"
                  style={{ flex: 1 }}
                  value={autoWorkspaceId}
                  onChange={(e) => setAutoWorkspaceId(e.target.value)}
                >
                  <option value="">No workspace selected</option>
                  {workspaces.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name}
                    </option>
                  ))}
                </select>
                <select
                  className="qv-select"
                  style={{ flex: 1 }}
                  value={autoModelId}
                  onChange={(e) => setAutoModelId(e.target.value)}
                >
                  {autoModels.length === 0 ? (
                    <option value={autoModelId || defaultModelId}>{autoModelId || defaultModelId}</option>
                  ) : (
                    autoModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 12.5 }}>
              <div>
                <div style={{ fontWeight: 500, marginBottom: 6 }}>{t('dialogs.executionLocation')}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input type="radio" className="qv-radio" checked readOnly /> {t('dialogs.runLocally')}
                  </label>
                </div>
              </div>

              <div>
                <div style={{ fontWeight: 500, marginBottom: 6 }}>{t('dialogs.schedule')}</div>
                <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                  <select
                    className="qv-select"
                    style={{ flex: 1 }}
                    value={autoScheduleType}
                    data-testid="automation-schedule-select"
                    onChange={(e) => setAutoScheduleType(e.target.value as AutomationScheduleType)}
                  >
                    <option value="interval">Every N minutes</option>
                    <option value="daily">{t('dialogs.scheduleDaily')}</option>
                    <option value="weekly">{t('dialogs.scheduleWeekly')}</option>
                    <option value="hourly">{t('dialogs.scheduleHourly')}</option>
                    <option value="cron">Custom cron</option>
                    <option value="once">One-time</option>
                  </select>
                  {(autoScheduleType === 'daily' || autoScheduleType === 'weekly') && (
                    <input
                      className="qv-input"
                      style={{ width: 90 }}
                      value={autoTime}
                      onChange={(e) => setAutoTime(e.target.value)}
                    />
                  )}
                </div>
                {autoScheduleType === 'weekly' && (
                  <select
                    className="qv-select"
                    style={{ width: '100%', marginBottom: 8 }}
                    value={autoWeekday}
                    onChange={(e) => setAutoWeekday(Number(e.target.value))}
                  >
                    <option value={1}>Monday</option>
                    <option value={2}>Tuesday</option>
                    <option value={3}>Wednesday</option>
                    <option value={4}>Thursday</option>
                    <option value={5}>Friday</option>
                    <option value={6}>Saturday</option>
                    <option value={0}>Sunday</option>
                  </select>
                )}
                {autoScheduleType === 'interval' && (
                  <input
                    type="number"
                    min={1}
                    max={59}
                    className="qv-input"
                    data-testid="automation-interval-input"
                    style={{ width: '100%', marginBottom: 8 }}
                    value={autoInterval}
                    onChange={(e) => setAutoInterval(Math.max(1, Math.min(59, Number(e.target.value) || 1)))}
                  />
                )}
                {autoScheduleType === 'cron' && (
                  <input
                    className="qv-input"
                    style={{ width: '100%', marginBottom: 8, fontFamily: 'var(--font-mono)' }}
                    placeholder="0 9 * * 1-5"
                    value={autoCronExpr}
                    onChange={(e) => setAutoCronExpr(e.target.value)}
                  />
                )}
                {autoScheduleType === 'once' && (
                  <input
                    type="datetime-local"
                    step={1}
                    className="qv-input"
                    style={{ width: '100%', marginBottom: 8 }}
                    value={autoRunAt}
                    onChange={(e) => setAutoRunAt(e.target.value)}
                  />
                )}
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Local time · {autoTimezone}</div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontWeight: 500 }}>{t('dialogs.setExpirationDate')}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('dialogs.expirationDesc')}</div>
                  </div>
                  <Toggle checked={autoExpire} onChange={setAutoExpire} />
                </div>
                {autoExpire && (
                  <input
                    type="date"
                    className="qv-input"
                    value={autoExpiresAt}
                    onChange={(e) => setAutoExpiresAt(e.target.value)}
                  />
                )}
              </div>

              <div>
                <div style={{ fontWeight: 500, marginBottom: 6 }}>{t('dialogs.taskOutput')}</div>
                <div style={{ display: 'flex', gap: 14 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input type="radio" className="qv-radio" checked={!autoMerged} onChange={() => setAutoMerged(false)} /> {t('dialogs.independentTask')}
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input type="radio" className="qv-radio" checked={autoMerged} onChange={() => setAutoMerged(true)} /> {t('dialogs.mergedTask')}
                  </label>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontWeight: 500 }}>{t('dialogs.executionAuthorization')}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('dialogs.executionAuthDesc')}</div>
                </div>
                <Toggle checked={autoAuth} onChange={setAutoAuth} />
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className="qv-btn"
              style={{ background: 'transparent', borderColor: 'transparent' }}
              onClick={() => setOpenModal('none')}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="qv-btn qv-btn-accent"
              data-testid="automation-create-submit"
              onClick={async () => {
                if (!window.qoder?.automations) return;
                try {
                  await window.qoder.automations.create({
                    name: autoName.trim() || 'Daily local check',
                    prompt: autoPrompt,
                    scheduleType: autoScheduleType,
                    timeOfDay: autoTime,
                    weekday: autoWeekday,
                    cronExpr: autoCronExpr,
                    intervalMinutes: autoInterval,
                    runAt: autoRunAt ? new Date(autoRunAt).toISOString() : null,
                    workspaceId: chosenWs?.id ?? null,
                    cwd: chosenWs?.path ?? '',
                    modelId: autoModelId || defaultModelId,
                    expiresAt: autoExpire && autoExpiresAt ? new Date(autoExpiresAt).toISOString() : null,
                    taskOutput: autoMerged ? 'merged' : 'independent',
                    executionAuthorized: autoAuth,
                    enabled: true,
                  });
                  pushToast('Automation created', 'success');
                  setOpenModal('none');
                } catch (err) {
                  pushToast(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err), 'error');
                }
              }}
            >
              {t('common.create')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (openModal === 'quickNotes') {
    return (
      <div className="modal-backdrop" onClick={() => setOpenModal('none')}>
        <div
          className="modal-card"
          style={{ width: 480, maxWidth: '92vw', padding: 18, gap: 12 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{t('dialogs.quickNotesTitle')}</h2>
            <button type="button" className="titlebar-icon-btn" onClick={() => setOpenModal('none')}><X size={16} /></button>
          </div>
          <textarea
            className="qv-textarea"
            rows={8}
            style={{ padding: 12, resize: 'vertical' }}
            placeholder={t('dialogs.quickNotesPlaceholder')}
            value={quickNotesText}
            onChange={(e) => setQuickNotesText(e.target.value)}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="qv-btn qv-btn-accent" onClick={() => setOpenModal('none')}>{t('common.close')}</button>
          </div>
        </div>
      </div>
    );
  }

  if (openModal === 'about') {
    return (
      <div className="modal-backdrop" onClick={() => setOpenModal('none')}>
        <div
          className="modal-card"
          style={{ width: 440, maxWidth: '90vw', padding: 20, gap: 14 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{t('dialogs.aboutTitle')}</h2>
            <button type="button" className="titlebar-icon-btn" onClick={() => setOpenModal('none')}><X size={16} /></button>
          </div>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>{t('dialogs.aboutDesc')}</p>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--accent)', fontWeight: 500 }}>
            Powered by Goose Desktop v1.62.0 (Apache-2.0)
          </p>
          {appInfo && (
            <div
              style={{
                padding: 12,
                borderRadius: 8,
                background: 'var(--bg-raised)',
                border: '1px solid var(--border-subtle)',
                fontSize: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                color: 'var(--text-muted)',
              }}
            >
              <div>Version: {appInfo.version}</div>
              <div>Electron: {appInfo.electronVersion} · Node: {appInfo.nodeVersion}</div>
              <div style={{ wordBreak: 'break-all' }}>Data dir: {appInfo.dataDir}</div>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <button type="button" className="qv-btn" onClick={() => void window.qoder.app.openDataDir()}>
              <Folder size={14} /> {t('settings.general.openFolder')}
            </button>
            <button type="button" className="qv-btn qv-btn-accent" onClick={() => setOpenModal('none')}>
              {t('common.close')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (openModal === 'manageModels') {
    return <ManageModelsModal />;
  }

  if (openModal === 'addModel') {
    return <AddModelModal />;
  }

  return null;
};
