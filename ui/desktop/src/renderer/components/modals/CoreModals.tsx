import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalShell } from '../ui/Modal';
import {
  FolderPlus,
  X,
  Folder,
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
import type { AutomationCreateInput, AutomationScheduleType } from '../../../shared/automations';
import { extractDroppedPaths, hasWorkspaceDropTransfer } from '../../../shared/dnd';
import type { ModelDescriptor } from '../../../shared/models';
import { useAppStore } from '../../store/appStore';
import { useSessionStore } from '../../store/sessionStore';
import { useSettingsStore } from '../../store/settingsStore';
import { Toggle } from '../Toggle';
import { ManageModelsModal } from './ManageModelsModal';
import { AddModelModal } from './AddModelModal';
import { Select } from '../ui/Select';

import { WORKSPACE_COLORS } from '../workspaceColors';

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


/** ISO time → the value of an <input type="datetime-local"> in local time. */
function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const CoreModals: React.FC = () => {
  const { t } = useTranslation();
  const openModal = useAppStore((s) => s.openModal);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const editingAutomationId = useAppStore((s) => s.editingAutomationId);
  const pushToast = useAppStore((s) => s.pushToast);

  const workspaces = useSessionStore((s) => s.workspaces);
  const addWorkspace = useSessionStore((s) => s.addWorkspace);
  const quickNotesText = useSessionStore((s) => s.quickNotesText);
  const setQuickNotesText = useSessionStore((s) => s.setQuickNotesText);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const selectedModelId = useSessionStore((s) => s.selectedModelId);
  const defaultModelId = useSettingsStore((s) => s.settings.model.defaultModelId);

  // New workspace state
  const [wsPath, setWsPath] = useState('');
  const [wsName, setWsName] = useState('');
  const [wsIcon, setWsIcon] = useState('folder');
  const [wsColor, setWsColor] = useState(WORKSPACE_COLORS[0]);
  const [wsIndex, setWsIndex] = useState(true);
  const [wsDropOver, setWsDropOver] = useState(false);

  // Create automation state
  const [autoName, setAutoName] = useState('');
  const [autoPromptDraft, setAutoPrompt] = useState<string | null>(null);
  const autoPrompt = autoPromptDraft ?? t('s31.misc.automationTemplate');
  const filledFromEditRef = React.useRef(false);
  const [autoScheduleType, setAutoScheduleType] = useState<AutomationScheduleType>('daily');
  const [autoTime, setAutoTime] = useState('09:00');
  const [autoWeekday, setAutoWeekday] = useState(1);
  const [autoCronExpr, setAutoCronExpr] = useState('0 9 * * 1-5');
  const [autoRunAt, setAutoRunAt] = useState('');
  const [autoInterval, setAutoInterval] = useState(5);
  const [autoWatchPath, setAutoWatchPath] = useState('');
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
    if (openModal === 'createAutomation' && !editingAutomationId) {
      if (filledFromEditRef.current) {
        filledFromEditRef.current = false;
        setAutoName('');
        setAutoPrompt(null);
      }
      setAutoWorkspaceId(activeWorkspaceId || workspaces[0]?.id || '');
      setAutoModelId(selectedModelId || defaultModelId);
    }
    if (openModal === 'createAutomation') {
      void window.qoder?.models
        ?.list()
        .then((res) => setAutoModels(res.models))
        .catch(() => undefined);
    }
  }, [openModal, activeWorkspaceId, workspaces, selectedModelId, defaultModelId, editingAutomationId]);

  // S25: Edit opens the same dialog filled with the saved automation.
  useEffect(() => {
    if (openModal !== 'createAutomation' || !editingAutomationId) return;
    void window.qoder?.automations?.list().then((snap) => {
      const a = snap.automations.find((x) => x.id === editingAutomationId);
      if (!a) return;
      filledFromEditRef.current = true;
      setAutoName(a.name);
      setAutoPrompt(a.prompt);
      setAutoScheduleType(a.scheduleType);
      setAutoTime(a.timeOfDay);
      setAutoWeekday(a.weekday);
      setAutoCronExpr(a.cronExpr || '0 9 * * 1-5');
      setAutoInterval(a.intervalMinutes || 5);
      setAutoWatchPath(a.watchPath ?? '');
      setAutoRunAt(a.runAt ? toLocalInputValue(a.runAt) : '');
      setAutoWorkspaceId(a.workspaceId ?? '');
      setAutoModelId(a.modelId);
      setAutoExpire(Boolean(a.expiresAt));
      setAutoExpiresAt(a.expiresAt ? a.expiresAt.slice(0, 10) : '');
      setAutoMerged(a.taskOutput === 'merged');
      setAutoAuth(a.executionAuthorized);
    });
  }, [openModal, editingAutomationId]);

  useEffect(() => {
    if (openModal === 'none') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenModal('none');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openModal, setOpenModal]);

  if (openModal === 'none') return null;

  if (openModal === 'newWorkspace') {
    return (
      <ModalShell testId="core-modal-newWorkspace" label={t('dialogs.newWorkspace')} style={{ width: 520, maxWidth: '92vw', padding: 20, gap: 14, background: 'var(--bg-modal-outer)' }} onClose={() => setOpenModal('none')}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{t('dialogs.newWorkspace')}</h2>
            <button type="button" className="titlebar-icon-btn" aria-label={t('common.close')} onClick={() => setOpenModal('none')}><X size={16} /></button>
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
              <div className="s28-field-label">{t('dialogs.fileLocation')}</div>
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
              <div className="s28-field-label">{t('dialogs.sourceFolders')}</div>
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
                    pushToast(t('s28.modals.dropFolderError'), 'error');
                    return;
                  }
                  const res = await window.qoder.workspace.validatePath(dropped[0]);
                  if (!res.ok || !res.resolvedPath) {
                    pushToast(res.message || t('s28.modals.invalidFolderError'), 'error');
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
                  fontSize: 'var(--text-sm)',
                  padding: '0 12px',
                }}
              >
                <FolderPlus size={16} />
                <span>{wsPath || t('dialogs.pickFolderHint')}</span>
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="s28-field-label">{t('dialogs.workspaceName')}</div>
              <input
                className="qv-input"
                placeholder={t('dialogs.workspaceNamePlaceholder')}
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="s28-field-label">{t('dialogs.workspaceIcon')}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {WORKSPACE_ICONS.map(({ id, Icon }) => {
                  const active = wsIcon === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setWsIcon(id)}
                      aria-label={t('s28.modals.workspaceIconAria', { id })}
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
              <div className="s28-field-label">{t('dialogs.workspaceColor')}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {WORKSPACE_COLORS.map((col) => (
                  <button
                    key={col}
                    type="button"
                    aria-label={t('s28.modals.workspaceColorAria', { color: col })}
                    title={col}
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
                <div className="s28-settings-hint">{t('dialogs.workspaceIndexDesc')}</div>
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
      </ModalShell>
    );
  }

  if (openModal === 'createAutomation') {
    const chosenWs = workspaces.find((w) => w.id === autoWorkspaceId) ?? null;
    return (
      <ModalShell testId="core-modal-createAutomation" label={editingAutomationId ? t('s25.automations.editTitle') : t('dialogs.createAutomation')} style={{ width: 800, maxWidth: '94vw', padding: 20, gap: 16, background: 'var(--bg-modal-outer)' }} onClose={() => setOpenModal('none')}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }} data-testid="automation-dialog-title">
                {editingAutomationId ? t('s25.automations.editTitle') : t('dialogs.createAutomation')}
              </h2>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('dialogs.createAutomationDesc')}</div>
            </div>
            <button type="button" className="titlebar-icon-btn" aria-label={t('common.close')} onClick={() => setOpenModal('none')}><X size={16} /></button>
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
                <Select
                  className="qv-select"
                  style={{ flex: 1 }}
                  value={autoWorkspaceId}
                  onChange={(e) => setAutoWorkspaceId(e.target.value)}
                >
                  <option value="">{t('s28.modals.noWorkspaceSelected')}</option>
                  {workspaces.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name}
                    </option>
                  ))}
                </Select>
                <Select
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
                </Select>
              </div>
            </div>

            <div className="s28-form-col">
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
                  <Select
                    className="qv-select"
                    style={{ flex: 1 }}
                    value={autoScheduleType}
                    data-testid="automation-schedule-select"
                    onChange={(e) => setAutoScheduleType(e.target.value as AutomationScheduleType)}
                  >
                    <option value="interval">{t('s28.modals.scheduleInterval')}</option>
                    <option value="daily">{t('dialogs.scheduleDaily')}</option>
                    <option value="weekly">{t('dialogs.scheduleWeekly')}</option>
                    <option value="hourly">{t('dialogs.scheduleHourly')}</option>
                    <option value="cron">{t('s28.modals.scheduleCron')}</option>
                    <option value="once">{t('s28.modals.scheduleOnce')}</option>
                    <option value="folder">{t('s31.automations.folder')}</option>
                  </Select>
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
                  <Select
                    className="qv-select"
                    style={{ width: '100%', marginBottom: 8 }}
                    value={autoWeekday}
                    onChange={(e) => setAutoWeekday(Number(e.target.value))}
                  >
                    <option value={1}>{t('s28.modals.weekdayMon')}</option>
                    <option value={2}>{t('s28.modals.weekdayTue')}</option>
                    <option value={3}>{t('s28.modals.weekdayWed')}</option>
                    <option value={4}>{t('s28.modals.weekdayThu')}</option>
                    <option value={5}>{t('s28.modals.weekdayFri')}</option>
                    <option value={6}>{t('s28.modals.weekdaySat')}</option>
                    <option value={0}>{t('s28.modals.weekdaySun')}</option>
                  </Select>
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
                {autoScheduleType === 'folder' ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                      <span className="s28-settings-hint" style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }} data-testid="automation-folder-path">
                        {autoWatchPath || t('s31.automations.folderNone')}
                      </span>
                      <button
                        type="button"
                        className="qv-btn"
                        data-testid="automation-folder-pick"
                        onClick={async () => {
                          const picked = await window.qoder.workspace.pickFolder();
                          if (picked) setAutoWatchPath(picked);
                        }}
                      >
                        {t('s31.automations.folderPick')}
                      </button>
                    </div>
                    <div className="s28-settings-hint">{t('s31.automations.folderHint')}</div>
                  </>
                ) : (
                  <div className="s28-settings-hint">{t('s28.modals.localTimezone', { timezone: autoTimezone })}</div>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontWeight: 500 }}>{t('dialogs.setExpirationDate')}</div>
                    <div className="s28-settings-hint">{t('dialogs.expirationDesc')}</div>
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
                  <div className="s28-settings-hint">{t('dialogs.executionAuthDesc')}</div>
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
                  const input: AutomationCreateInput = {
                    name: autoName.trim() || t('s28.modals.defaultAutomationName'),
                    prompt: autoPrompt,
                    scheduleType: autoScheduleType,
                    timeOfDay: autoTime,
                    weekday: autoWeekday,
                    cronExpr: autoCronExpr,
                    intervalMinutes: autoInterval,
                    watchPath: autoWatchPath || undefined,
                    runAt: autoRunAt ? new Date(autoRunAt).toISOString() : null,
                    workspaceId: chosenWs?.id ?? null,
                    cwd: chosenWs?.path ?? '',
                    modelId: autoModelId || defaultModelId,
                    expiresAt: autoExpire && autoExpiresAt ? new Date(autoExpiresAt).toISOString() : null,
                    taskOutput: autoMerged ? 'merged' : 'independent',
                    executionAuthorized: autoAuth,
                  };
                  if (editingAutomationId) {
                    await window.qoder.automations.update(editingAutomationId, input);
                    pushToast(t('s25.automations.saved'), 'success');
                  } else {
                    await window.qoder.automations.create({ ...input, enabled: true });
                    pushToast(t('s28.modals.automationCreated'), 'success');
                  }
                  setOpenModal('none');
                } catch (err) {
                  pushToast(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err), 'error');
                }
              }}
            >
              {editingAutomationId ? t('s25.automations.save') : t('common.create')}
            </button>
          </div>
      </ModalShell>
    );
  }

  if (openModal === 'quickNotes') {
    return (
      <ModalShell testId="core-modal-quickNotes" label={t('dialogs.quickNotesTitle')} style={{ width: 480, maxWidth: '92vw', padding: 18, gap: 12 }} onClose={() => setOpenModal('none')}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{t('dialogs.quickNotesTitle')}</h2>
            <button type="button" className="titlebar-icon-btn" aria-label={t('common.close')} onClick={() => setOpenModal('none')}><X size={16} /></button>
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
      </ModalShell>
    );
  }

  if (openModal === 'about') {
    return (
      <ModalShell testId="core-modal-about" label={t('dialogs.aboutTitle')} style={{ width: 440, maxWidth: '90vw', padding: 20, gap: 14 }} onClose={() => setOpenModal('none')}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{t('dialogs.aboutTitle')}</h2>
            <button type="button" className="titlebar-icon-btn" aria-label={t('common.close')} onClick={() => setOpenModal('none')}><X size={16} /></button>
          </div>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>{t('dialogs.aboutDesc')}</p>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--accent)', fontWeight: 500 }}>
            Powered by Goose Desktop v1.62.0 (Apache-2.0)
          </p>
          <p data-testid="about-licenses" style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
            Skein © 2026 Bbotirov · Skein code: MIT · goose: Apache License 2.0, attribution in NOTICE next to Skein.exe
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
              <div>{t('s28.modals.aboutVersion', { version: appInfo.version })}</div>
              <div>{t('s28.modals.aboutRuntime', { electron: appInfo.electronVersion, node: appInfo.nodeVersion })}</div>
              <div style={{ wordBreak: 'break-all' }}>{t('s28.modals.aboutDataDir', { path: appInfo.dataDir })}</div>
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
      </ModalShell>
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
