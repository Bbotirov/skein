import { confirmDialog } from '../components/ui/ConfirmDialog';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  Pencil,
  Play,
  RefreshCw,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react';
import { AUTOMATION_TEMPLATES, type AutomationsSnapshot } from '../../shared/automations';
import { Toggle } from '../components/Toggle';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { Select } from '../components/ui/Select';

export const AutomationsView: React.FC = () => {
  const { t } = useTranslation();
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const openAutomationEditor = useAppStore((s) => s.openAutomationEditor);
  const navigate = useAppStore((s) => s.navigate);
  const pushToast = useAppStore((s) => s.pushToast);

  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const setActiveTaskId = useSessionStore((s) => s.setActiveTaskId);
  const syncTaskList = useSessionStore((s) => s.syncTaskList);

  const [snapshot, setSnapshot] = useState<AutomationsSnapshot>({
    automations: [],
    history: [],
    keepAwake: false,
    keepAwakeActive: false,
  });
  const [tab, setTab] = useState<'automations' | 'templates' | 'history'>('automations');
  const [sortBy, setSortBy] = useState<'newest' | 'name'>('newest');
  const [runningId, setRunningId] = useState<string | null>(null);
  const prevHistoryLenRef = useRef<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const anyRunning = snapshot.history.some((h) => h.status === 'running');

  // S25: live elapsed time of running automations
  useEffect(() => {
    if (!anyRunning) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [anyRunning]);

  const openTask = (sessionId: string) => {
    setActiveTaskId(sessionId);
    navigate('chat', { taskId: sessionId });
  };

  const reload = async (): Promise<void> => {
    if (!window.qoder?.automations) return;
    const next = await window.qoder.automations.list();
    setSnapshot(next);
    prevHistoryLenRef.current = next.history.length;
  };

  useEffect(() => {
    void reload();
    if (!window.qoder?.automations?.onChanged) return undefined;
    return window.qoder.automations.onChanged((next) => {
      setSnapshot(next);
      if (prevHistoryLenRef.current !== null && next.history.length > prevHistoryLenRef.current) {
        void useSessionStore.getState().syncTaskList();
      }
      prevHistoryLenRef.current = next.history.length;
    });
  }, []);

  const visibleAutomations = useMemo(() => {
    const base = snapshot.automations;
    if (sortBy === 'name') {
      return [...base].sort((a, b) => a.name.localeCompare(b.name));
    }
    return base;
  }, [snapshot.automations, sortBy]);

  const handleRunNow = async (id: string): Promise<void> => {
    if (!window.qoder?.automations) return;
    setRunningId(id);
    try {
      const res = await window.qoder.automations.runNow(id);
      if (res.ok && res.sessionId) {
        await syncTaskList();
        pushToast('Automation executed cleanly', 'success');
      } else if (/cancel/i.test(res.error ?? '')) {
        pushToast(t('s25.automations.cancelledToast'), 'info');
      } else {
        pushToast(`Automation run finished: ${res.error || 'failed'}`, 'error');
      }
    } finally {
      setRunningId(null);
    }
  };

  const handleUseTemplate = async (tplId: string): Promise<void> => {
    const tpl = AUTOMATION_TEMPLATES.find((x) => x.id === tplId);
    if (!tpl || !window.qoder?.automations) return;
    const activeWs = workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0];
    await window.qoder.automations.create({
      name: tpl.name,
      prompt: tpl.prompt,
      scheduleType: tpl.scheduleType,
      timeOfDay: tpl.timeOfDay,
      weekday: tpl.weekday,
      workspaceId: activeWs?.id ?? null,
      cwd: activeWs?.path ?? '',
      taskOutput: 'independent',
      executionAuthorized: false,
      enabled: true,
    });
    setTab('automations');
    pushToast(`Created automation "${tpl.name}"`, 'success');
  };

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 28px 32px' }} data-testid="automations-view">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginBottom: 18 }}>
        <button
          type="button"
          className="titlebar-icon-btn"
          title="Refresh"
          onClick={() => {
            void reload();
            pushToast('Automations refreshed', 'info');
          }}
        >
          <RefreshCw size={15} />
        </button>
        <button type="button" className="qv-btn" onClick={() => navigate('new-task')}>
          {t('views.createWithQoder')}
        </button>
        <button
          type="button"
          className="qv-btn qv-btn-accent"
          onClick={() => setOpenModal('createAutomation')}
        >
          {t('views.newAutomation')}
        </button>
      </div>

      <div style={{ maxWidth: 860, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('views.automationsTitle')}</h1>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
            {t('views.automationsSubtitle')}
          </p>
        </div>

        {/* Keep awake banner */}
        <div
          style={{
            borderRadius: 10,
            background: 'var(--info-dim)',
            border: '1px solid rgba(94, 188, 255, 0.28)',
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--info)' }}>
            <Info size={15} style={{ flexShrink: 0 }} />
            <span>
              <strong>{t('views.keepDeviceAwake')}</strong>{' '}
              <span style={{ opacity: 0.9 }}>{t('views.keepDeviceAwakeDesc')}</span>
              {snapshot.keepAwakeActive && (
                <span data-testid="automations-keep-awake-active" style={{ marginLeft: 6, fontWeight: 600 }}>
                  · active
                </span>
              )}
            </span>
          </div>
          <Toggle
            checked={snapshot.keepAwake}
            testId="automations-keep-awake-toggle"
            onChange={(next) => {
              void window.qoder?.automations?.setKeepAwake(next);
            }}
            ariaLabel={t('views.keepDeviceAwake')}
          />
        </div>

        {/* Tabs + Filters */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            {(
              [
                ['automations', `${t('views.tabAutomations')} (${snapshot.automations.length})`],
                ['templates', t('views.tabTemplates')],
                ['history', `${t('views.tabRunHistory')} (${snapshot.history.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-testid={`automations-tab-${id}`}
                aria-pressed={tab === id}
                onClick={() => setTab(id)}
                style={{
                  fontSize: 13.5,
                  fontWeight: tab === id ? 600 : 400,
                  color: tab === id ? 'var(--text-primary)' : 'var(--text-muted)',
                  paddingBottom: 4,
                  borderBottom: 'none',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Sorting applies to the automations list only, and only matters with two or more. */}
          {tab === 'automations' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Select
                className="qv-select"
                style={{ height: 28, fontSize: 12 }}
                value={sortBy}
                aria-label="Sort automations"
                disabled={snapshot.automations.length < 2}
                title={snapshot.automations.length < 2 ? 'Nothing to sort yet' : undefined}
                onChange={(e) => setSortBy(e.target.value as 'newest' | 'name')}
              >
                <option value="newest">{t('views.newestFirst')}</option>
                <option value="name">Name (A–Z)</option>
              </Select>
            </div>
          )}
        </div>

        {/* Content */}
        {tab === 'templates' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
            {AUTOMATION_TEMPLATES.map((tpl) => (
              <div
                key={tpl.id}
                style={{
                  padding: '16px 18px',
                  borderRadius: 12,
                  background: 'var(--bg-raised)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{tpl.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{tpl.description}</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>
                    {tpl.scheduleType} · {tpl.timeOfDay}
                  </span>
                  <button
                    type="button"
                    className="qv-btn qv-btn-accent"
                    style={{ height: 28 }}
                    onClick={() => void handleUseTemplate(tpl.id)}
                  >
                    Use template
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'history' && (
          snapshot.history.length === 0 ? (
            <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
              No scheduled or manual automation runs recorded yet.
            </div>
          ) : (
            <div
              style={{
                borderRadius: 12,
                background: 'var(--bg-raised)',
                border: '1px solid var(--border-subtle)',
                overflow: 'hidden',
              }}
            >
              {snapshot.history.map((item, idx) => (
                <div
                  key={item.id}
                  data-testid="automation-history-item"
                  data-status={item.status}
                  style={{
                    padding: '12px 16px',
                    borderBottom: idx === snapshot.history.length - 1 ? 'none' : '1px solid var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 500 }}>
                      {item.status === 'success' ? (
                        <CheckCircle2 size={14} style={{ color: 'var(--ok)' }} />
                      ) : item.status === 'error' ? (
                        <XCircle size={14} style={{ color: 'var(--danger-soft)' }} />
                      ) : item.status === 'cancelled' ? (
                        <Square size={12} style={{ color: 'var(--text-muted)' }} />
                      ) : (
                        <Clock size={14} style={{ color: 'var(--accent)' }} />
                      )}
                      <span>{item.automationName}</span>
                      <span className="qv-badge-beta">{item.trigger}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                      {new Date(item.startedAt).toLocaleString()}
                      {` · ${item.status}`}
                      {item.durationMs !== null ? ` · ${(item.durationMs / 1000).toFixed(1)}s` : ''}
                      {item.error ? ` · ${item.error}` : item.summary ? ` · ${item.summary}` : ''}
                    </div>
                  </div>
                  {item.sessionId && (
                    <button
                      type="button"
                      className="qv-btn"
                      style={{ height: 28, fontSize: 12 }}
                      onClick={() => openTask(item.sessionId)}
                    >
                      <ExternalLink size={12} /> Open session
                    </button>
                  )}
                </div>
              ))}
            </div>
          )
        )}

        {tab === 'automations' && (
          visibleAutomations.length === 0 ? (
            <div
              style={{
                minHeight: 260,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                gap: 8,
              }}
            >
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 11,
                  border: '1px solid var(--border-default)',
                  background: 'var(--bg-raised)',
                  display: 'grid',
                  placeItems: 'center',
                  color: 'var(--text-muted)',
                }}
              >
                <CalendarDays size={20} />
              </div>
              <div style={{ fontSize: 15, fontWeight: 600 }}>{t('views.noAutomationsYet')}</div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{t('views.noAutomationsHint')}</div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {visibleAutomations.map((auto) => {
                const liveRun = snapshot.history.find((h) => h.automationId === auto.id && h.status === 'running');
                return (
                <div
                  key={auto.id}
                  data-testid={`automation-card-${auto.id}`}
                  style={{
                    padding: '13px 16px',
                    borderRadius: 11,
                    background: 'var(--bg-raised)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 14, fontWeight: 600 }}>{auto.name}</span>
                      <span className="qv-badge-beta">{auto.taskOutput}</span>
                      {!auto.enabled && (
                        <span className="qv-badge-beta" data-testid={`automation-paused-${auto.id}`}>
                          {t('s25.automations.paused')}
                        </span>
                      )}
                      {auto.lastStatus !== 'idle' && auto.lastStatus !== 'running' && (
                        <span
                          data-testid={`automation-status-${auto.id}`}
                          data-status={auto.lastStatus}
                          style={{
                            fontSize: 11,
                            color:
                              auto.lastStatus === 'success'
                                ? 'var(--ok)'
                                : auto.lastStatus === 'error'
                                  ? 'var(--danger-soft)'
                                  : 'var(--accent)',
                          }}
                        >
                          {t(`s25.automations.status.${auto.lastStatus}`)}
                        </span>
                      )}
                      {liveRun && (
                        <span data-testid={`automation-live-${auto.id}`} style={{ fontSize: 11.5, color: 'var(--accent)' }}>
                          {t('s25.automations.runningFor', { seconds: Math.max(0, Math.round((nowMs - new Date(liveRun.startedAt).getTime()) / 1000)) })}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                      {auto.scheduleLabel} · {auto.timezone} · Model: {auto.modelId} · Runs: {auto.runCount}
                      {auto.nextRunAt ? ` · Next: ${new Date(auto.nextRunAt).toLocaleString()}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                    {auto.lastError && (
                      <span style={{ fontSize: 11.5, color: 'var(--danger-soft)', maxWidth: 220 }} title={auto.lastError}>
                        {auto.lastError.slice(0, 60)}
                      </span>
                    )}
                    {auto.mergedSessionId && (
                      <button
                        type="button"
                        className="qv-btn"
                        style={{ height: 28, fontSize: 12 }}
                        onClick={() => {
                          setActiveTaskId(auto.mergedSessionId);
                          navigate('chat', { taskId: auto.mergedSessionId });
                        }}
                      >
                        Session
                      </button>
                    )}
                    {liveRun?.sessionId && (
                      <button
                        type="button"
                        className="qv-btn"
                        style={{ height: 28, fontSize: 12 }}
                        data-testid={`automation-open-run-${auto.id}`}
                        onClick={() => openTask(liveRun.sessionId)}
                      >
                        <ExternalLink size={12} /> {t('s25.automations.openTask')}
                      </button>
                    )}
                    {liveRun && (
                      <button
                        type="button"
                        className="qv-btn"
                        style={{ height: 28, fontSize: 12, color: 'var(--danger-soft)' }}
                        data-testid={`automation-cancel-${auto.id}`}
                        onClick={() => void window.qoder?.automations?.cancel(auto.id)}
                      >
                        <Square size={11} fill="currentColor" /> {t('s25.automations.cancel')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="titlebar-icon-btn"
                      aria-label={t('s25.automations.edit')}
                      title={t('s25.automations.edit')}
                      data-testid={`automation-edit-${auto.id}`}
                      onClick={() => openAutomationEditor(auto.id)}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      className="qv-btn"
                      style={{ height: 28 }}
                      data-testid={`automation-run-now-${auto.id}`}
                      disabled={runningId === auto.id || Boolean(liveRun)}
                      onClick={() => void handleRunNow(auto.id)}
                    >
                      <Play size={13} /> {runningId === auto.id || liveRun ? 'Running…' : 'Run now'}
                    </button>
                    <Toggle
                      checked={auto.enabled}
                      testId={`automation-enabled-${auto.id}`}
                      ariaLabel={auto.enabled ? t('s25.automations.pause', { name: auto.name }) : t('s25.automations.resume', { name: auto.name })}
                      onChange={(enabled) => {
                        void window.qoder?.automations?.update(auto.id, { enabled });
                      }}
                    />
                    <button
                      type="button"
                      className="titlebar-icon-btn"
                      aria-label={`Delete ${auto.name}`}
                      data-testid={`automation-delete-${auto.id}`}
                      onClick={async () => {
                        if (await confirmDialog({ title: t('s24.confirm.deleteAutomationTitle', { name: auto.name }), body: t('s24.confirm.deleteAutomationBody'), confirmLabel: t('s24.confirm.actionDelete'), danger: true })) {
                          void window.qoder?.automations?.delete(auto.id);
                        }
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          )
        )}
      </div>
    </div>
  );
};
