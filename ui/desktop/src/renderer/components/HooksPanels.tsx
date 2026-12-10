import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Ban, CheckCircle2, Plus, Trash2, Webhook, XCircle } from 'lucide-react';
import type { HookBlockRule, HookPluginInfo, HookRunRecord } from '../../shared/hooks';
import { useAppStore } from '../store/appStore';
import { useHooksStore } from '../store/hooksStore';
import { Toggle } from './Toggle';
import { formatHookDuration } from './transcript/TurnHooks';

const card = {
  padding: '12px 14px',
  borderRadius: 10,
  border: '1px solid var(--border-subtle)',
  background: 'var(--bg-raised)',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
} as const;

function RunStatus({ status }: { status: HookRunRecord['status'] }) {
  if (status === 'blocked') return <Ban size={12} style={{ color: 'var(--warning, #c9a227)', flexShrink: 0 }} />;
  if (status === 'fail') return <XCircle size={12} style={{ color: 'var(--danger)', flexShrink: 0 }} />;
  return <CheckCircle2 size={12} style={{ color: 'var(--ok)', flexShrink: 0 }} />;
}

function useHooksSnapshot(activeCwd?: string) {
  const snapshot = useHooksStore((s) => s.snapshot);
  const load = useHooksStore((s) => s.loadSnapshot);
  useEffect(() => {
    void load(activeCwd);
  }, [activeCwd, load]);
  return { snapshot, reload: () => load(activeCwd) };
}

function PluginCard({ plugin, onToggle }: { plugin: HookPluginInfo; onToggle: (v: boolean) => void }) {
  const { t } = useTranslation();
  const scope =
    plugin.scope === 'skein' ? t('hooks.pluginScopeSkein') : plugin.scope === 'workspace' ? t('hooks.pluginScopeWorkspace') : t('hooks.pluginScopeRoot');
  return (
    <div data-testid="hooks-plugin" data-plugin={plugin.name} data-status={plugin.status} data-enabled={plugin.enabled} style={card}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Webhook size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 600 }}>{plugin.name}</div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {scope} · {t('hooks.runs', { count: plugin.runCount })}
            {plugin.lastRun ? ` · ${plugin.lastRun.event} ${formatHookDuration(plugin.lastRun.durationMs)} ${plugin.lastRun.status}` : ''}
          </div>
        </div>
        {plugin.toggleable ? (
          <span data-testid={`hooks-toggle-${plugin.name}`}>
            <Toggle checked={plugin.enabled} onChange={onToggle} />
          </span>
        ) : null}
      </div>
      {plugin.status !== 'ok' && (
        <div data-testid="hooks-plugin-problem" style={{ fontSize: 12, color: plugin.status === 'invalid' ? 'var(--danger-soft)' : 'var(--warning, #c9a227)', display: 'flex', gap: 6, alignItems: 'center' }}>
          <AlertTriangle size={12} /> {plugin.statusDetail}
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {plugin.events.map((ev) => (
          <span key={ev} style={{ fontSize: 10.5, padding: '1px 6px', borderRadius: 6, border: '1px solid var(--border-subtle)', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
            {ev}
          </span>
        ))}
      </div>
    </div>
  );
}

function RecentRuns({ runs, limit }: { runs: HookRunRecord[]; limit: number }) {
  const { t } = useTranslation();
  return (
    <div style={card} data-testid="hooks-recent">
      <div style={{ fontSize: 13, fontWeight: 600 }}>{t('hooks.recentRuns')}</div>
      {runs.length === 0 && <div style={{ fontSize: 12, color: 'var(--text-faint)' }}>{t('hooks.noRuns')}</div>}
      {runs.slice(0, limit).map((r) => (
        <div key={r.id} data-testid="hooks-recent-run" data-event={r.event} data-status={r.status} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, minWidth: 0 }}>
          <RunStatus status={r.status} />
          <span style={{ fontFamily: 'var(--font-mono)', flexShrink: 0 }}>{r.event}</span>
          <span style={{ color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
            {r.plugin}/{r.hook}
            {r.toolName ? ` · ${r.toolName}` : ''}
            {r.reason ? ` · ${r.reason}` : ''}
          </span>
          <span style={{ marginLeft: 'auto', color: 'var(--text-faint)', flexShrink: 0 }}>
            {formatHookDuration(r.durationMs)} · {new Date(r.ts).toLocaleTimeString()}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Extensions → Hooks: plugins, their events and recent runs, with on/off. */
export function HooksOverview({ activeCwd, recentLimit = 12 }: { activeCwd?: string; recentLimit?: number }) {
  const { t } = useTranslation();
  const { snapshot, reload } = useHooksSnapshot(activeCwd);
  if (!snapshot) return null;
  return (
    <div data-testid="hooks-overview" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {!snapshot.available && (
        <div data-testid="hooks-unavailable" style={{ ...card, color: 'var(--warning, #c9a227)', flexDirection: 'row', alignItems: 'center', fontSize: 12.5 }}>
          <AlertTriangle size={14} /> {t('hooks.unavailable')}: {snapshot.unavailableReason}
        </div>
      )}
      {snapshot.plugins.map((p) => (
        <PluginCard
          key={`${p.scope}:${p.dir}`}
          plugin={p}
          onToggle={(v) => {
            void window.qoder.hooks.setEnabled(p.name, v).then(() => reload());
          }}
        />
      ))}
      <RecentRuns runs={snapshot.recent} limit={recentLimit} />
      <div style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>{t('hooks.limitation')}</div>
    </div>
  );
}

/** Extensions toolbar counter, like Qoder: plugins with hooks on / all. */
export function useHooksCounter(activeCwd?: string): string {
  const { snapshot } = useHooksSnapshot(activeCwd);
  if (!snapshot) return '0 / 0';
  return `${snapshot.plugins.filter((p) => p.enabled).length} / ${snapshot.plugins.length}`;
}

function RulesEditor({ initial }: { initial: HookBlockRule[] }) {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const [rules, setRules] = useState<HookBlockRule[]>(initial);
  useEffect(() => setRules(initial), [initial]);
  const patch = (i: number, p: Partial<HookBlockRule>) => setRules((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <div style={card} data-testid="hooks-rules">
      <div style={{ fontSize: 13, fontWeight: 600 }}>{t('hooks.rules')}</div>
      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('hooks.rulesHint')}</div>
      {rules.map((r, i) => (
        <div key={r.id || i} data-testid="hooks-rule" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <Toggle checked={r.enabled} onChange={(v) => patch(i, { enabled: v })} />
          <input className="qv-input" aria-label={t('hooks.toolPattern')} placeholder={t('hooks.toolPattern')} style={{ width: 120 }} value={r.toolPattern} onChange={(e) => patch(i, { toolPattern: e.target.value })} />
          <input className="qv-input" aria-label={t('hooks.inputPattern')} placeholder={t('hooks.inputPattern')} style={{ flex: 1 }} value={r.inputPattern} onChange={(e) => patch(i, { inputPattern: e.target.value })} />
          <input className="qv-input" aria-label={t('hooks.reason')} placeholder={t('hooks.reason')} style={{ flex: 1 }} value={r.reason} onChange={(e) => patch(i, { reason: e.target.value })} />
          <button type="button" className="qv-btn" aria-label={t('hooks.removeRule')} title={t('hooks.removeRule')} onClick={() => setRules((rs) => rs.filter((_, j) => j !== i))}>
            <Trash2 size={13} />
          </button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          className="qv-btn"
          data-testid="hooks-add-rule"
          onClick={() => setRules((rs) => [...rs, { id: `rule-${Date.now().toString(36)}`, enabled: true, toolPattern: '^shell$', inputPattern: '', reason: '' }])}
        >
          <Plus size={13} /> {t('hooks.addRule')}
        </button>
        <button
          type="button"
          className="qv-btn qv-btn-accent"
          data-testid="hooks-save-rules"
          onClick={() => {
            window.qoder.hooks
              .saveRules(rules)
              .then((saved) => {
                setRules(saved);
                pushToast(t('hooks.rulesSaved'), 'success');
              })
              .catch((err: unknown) => pushToast(err instanceof Error ? err.message : String(err), 'error'));
          }}
        >
          {t('hooks.saveRules')}
        </button>
      </div>
    </div>
  );
}

/** Settings → Hooks: the same overview plus a real Test run and PreToolUse block rules. */
export function HooksSettingsPanel({ activeCwd }: { activeCwd?: string }) {
  const { t } = useTranslation();
  const { snapshot, reload } = useHooksSnapshot(activeCwd);
  const [testState, setTestState] = useState<{ busy: boolean; text?: string; ok?: boolean }>({ busy: false });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.hooks')}</h1>
        <button
          type="button"
          className="qv-btn qv-btn-accent"
          data-testid="hooks-test-btn"
          disabled={testState.busy || !snapshot?.available}
          title={snapshot && !snapshot.available ? snapshot.unavailableReason : undefined}
          onClick={() => {
            setTestState({ busy: true });
            void window.qoder.hooks.test().then((res) => {
              setTestState(
                res.ok
                  ? { busy: false, ok: true, text: t('hooks.testOk', { ms: formatHookDuration(res.record.durationMs) }) }
                  : { busy: false, ok: false, text: t('hooks.testFailed', { error: res.error }) },
              );
              void reload();
            });
          }}
        >
          {testState.busy ? t('hooks.testing') : t('hooks.test')}
        </button>
      </div>
      {testState.text && (
        <div data-testid="hooks-test-result" data-ok={testState.ok} style={{ fontSize: 12.5, color: testState.ok ? 'var(--ok)' : 'var(--danger-soft)' }}>
          {testState.text}
        </div>
      )}
      {snapshot && (
        <div style={{ fontSize: 11.5, color: 'var(--text-faint)', fontFamily: 'var(--font-mono)' }} className="selectable-text">
          {snapshot.eventsFile}
        </div>
      )}
      {snapshot && <RulesEditor initial={snapshot.rules} />}
      <HooksOverview activeCwd={activeCwd} recentLimit={40} />
    </div>
  );
}
