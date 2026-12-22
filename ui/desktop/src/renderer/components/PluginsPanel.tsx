import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { AlertTriangle, FolderOpen, MonitorUp, Puzzle, Trash2 } from 'lucide-react';
import type { PluginInfo, PluginsSnapshot } from '../../shared/plugins';
import { pluginMcpCommandAllowed } from '../../shared/plugins';
import { useAppStore } from '../store/appStore';
import { useMcpAppStore } from '../store/mcpAppStore';
import { confirmDialog } from './ui/ConfirmDialog';
import { Toggle } from './Toggle';
import { EmptyState } from './ui/EmptyState';

type Props = {
  snapshot: PluginsSnapshot | null;
  error: string | null;
  onChanged: (next: PluginsSnapshot) => void;
};

function chips(p: PluginInfo, t: TFunction): string[] {
  const out: string[] = [];
  if (p.skills.length) out.push(t('s28.plugins.skillCount', { count: p.skills.length }));
  if (p.hasMcp) out.push('MCP');
  if (p.commands.length) out.push(t('s28.plugins.commandCount', { count: p.commands.length }));
  if (p.hasHooks) out.push(p.hooksActive ? t('s28.plugins.hooksActive') : t('s28.plugins.hooksLabel'));
  if (p.hasUi) out.push('UI');
  return out;
}

/** S25 L-P1: what turning a plugin on will run, shown before the user approves it. */
function approvalItems(p: PluginInfo, t: TFunction): string[] {
  const out: string[] = [];
  const mcp = p.manifest?.mcp;
  if (mcp) {
    const line = [mcp.command, ...(mcp.args ?? [])].join(' ');
    out.push(
      pluginMcpCommandAllowed(mcp.command)
        ? t('s31.plugins.startsMcp', { line })
        : t('s31.plugins.startsUnusualMcp', { line }),
    );
  }
  if (p.hasHooks) out.push(t('s31.plugins.addsHooks'));
  if (p.skills.length) out.push(t('s31.plugins.addsSkills', { count: p.skills.length, names: p.skills.join(', ') }));
  if (p.hasUi) out.push(t('s31.plugins.hasUi'));
  if (!out.length) out.push(t('s31.plugins.commandsOnly'));
  return out;
}

async function confirmPlugin(p: PluginInfo, action: 'register' | 'enable', t: TFunction): Promise<boolean> {
  return confirmDialog({
    title: action === 'register' ? t('s31.plugins.registerTitle', { id: p.id }) : t('s31.plugins.enableTitle', { id: p.id }),
    body: p.needsApproval
      ? t('s31.plugins.changedOutside')
      : t('s31.plugins.from', { dir: p.dir }),
    items: approvalItems(p, t),
    confirmLabel: action === 'register' ? t('s31.plugins.register') : t('s31.plugins.enable'),
    testId: `plugin-approve-dialog-${p.id}`,
  });
}

export function PluginsPanel({ snapshot, error, onChanged }: Props) {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  const run = async (id: string, fn: () => Promise<PluginsSnapshot | void>) => {
    setBusy(id);
    try {
      const next = await fn();
      if (next) onChanged(next);
    } catch (err) {
      pushToast(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  if (error) return <div role="alert" className="plugins-error">{error}</div>;
  if (!snapshot) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="plugins-panel">
      <div className="plugins-note">
        {t('s28.plugins.localPluginsIn')} <code>{snapshot.pluginsDir}</code>. {t('s28.plugins.registryFile')} <code>installed_plugins.json</code>;{' '}
        {t('s28.plugins.enabledPluginsIn')} <code>enabledPlugins</code> in <code>{snapshot.settingsPath}</code>.
        {!snapshot.hooksSupported && snapshot.hooksUnsupportedReason && <> {snapshot.hooksUnsupportedReason}</>}
      </div>

      {snapshot.plugins.length === 0 && (
        <div data-testid="plugins-empty">
          <EmptyState title={t('s28.plugins.noPluginsYet')} />
        </div>
      )}

      {snapshot.plugins.map((p) => {
        const errors = p.issues.filter((i) => i.level === 'error');
        const warnings = p.issues.filter((i) => i.level === 'warning');
        return (
          <div
            key={p.id}
            data-testid={`plugin-row-${p.id}`}
            data-enabled={p.enabled}
            data-valid={p.valid}
            style={{
              padding: '14px 16px',
              borderRadius: 12,
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-raised)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ width: 34, height: 34, borderRadius: 9, background: 'var(--bg-hover)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                <Puzzle size={16} style={{ color: p.valid ? 'var(--accent)' : 'var(--text-muted)' }} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>{p.id}</span>
                  {p.manifest && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>v{p.manifest.version}</span>}
                  {!p.registered && <span className="files-badge">{t('s28.plugins.notRegistered')}</span>}
                  {p.needsApproval && (
                    <span className="files-badge" data-testid={`plugin-needs-approval-${p.id}`} style={{ color: 'var(--accent)' }}>
                      {t('s28.plugins.needsApproval')}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {p.manifest?.description ?? t('s28.plugins.manifestErrors')}
                </div>
              </div>
              {p.hasUi && p.valid && (
                <>
                  {p.enabled && p.approved && (
                    <button
                      type="button"
                      className="qv-btn"
                      style={{ height: 30 }}
                      data-testid={`plugin-open-app-${p.id}`}
                      onClick={() => useMcpAppStore.getState().openPluginApp(p.id)}
                    >
                      <MonitorUp size={13} aria-hidden="true" /> {t('s28.plugins.mcpApp')}
                    </button>
                  )}
                  <button type="button" className="qv-btn" style={{ height: 30 }} data-testid={`plugin-open-ui-${p.id}`} onClick={() => void run(p.id, async () => {
                    const r = await window.qoder.plugins.openUi(p.id);
                    if (!r.ok) throw new Error(r.error ?? t('s28.plugins.openUiError'));
                  })}>
                    <MonitorUp size={13} aria-hidden="true" /> {t('s28.plugins.openUi')}
                  </button>
                </>
              )}
              <button type="button" className="qv-btn" style={{ height: 30 }} title={t('s28.plugins.openFolder')} aria-label={t('s28.plugins.openFolderAria', { id: p.id })} data-testid={`plugin-open-dir-${p.id}`} onClick={() => void window.qoder.plugins.openDir(p.id)}>
                <FolderOpen size={13} />
              </button>
              <button type="button" className="qv-btn" style={{ height: 30 }} title={t('s28.plugins.deletePlugin')} aria-label={t('s28.plugins.deleteAria', { id: p.id })} data-testid={`plugin-remove-${p.id}`} onClick={() => setConfirmRemove(p.id)}>
                <Trash2 size={13} />
              </button>
              {p.needsApproval && (
                <button
                  type="button"
                  className="qv-btn qv-btn-accent"
                  style={{ height: 30 }}
                  data-testid={`plugin-approve-${p.id}`}
                  disabled={busy === p.id}
                  onClick={() => void run(p.id, async () => ((await confirmPlugin(p, 'enable', t)) ? window.qoder.plugins.setEnabled(p.id, true) : undefined))}
                >
                  {t('s28.plugins.reviewApprove')}
                </button>
              )}
              {p.registered ? (
                <Toggle
                  checked={p.enabled && !p.needsApproval}
                  disabled={busy === p.id || (!p.valid && !p.enabled)}
                  onChange={(v: boolean) =>
                    void run(p.id, async () => (v && !(await confirmPlugin(p, 'enable', t)) ? undefined : window.qoder.plugins.setEnabled(p.id, v)))
                  }
                  ariaLabel={t('s28.plugins.registerToggleAria', { id: p.id })}
                  testId={`plugin-toggle-${p.id}`}
                />
              ) : (
                <button type="button" className="qv-btn qv-btn-accent" style={{ height: 30 }} data-testid={`plugin-register-${p.id}`} disabled={busy === p.id} onClick={() => void run(p.id, async () => ((await confirmPlugin(p, 'register', t)) ? window.qoder.plugins.register(p.id) : undefined))}>
                  {t('s28.plugins.register')}
                </button>
              )}
            </div>

            {chips(p, t).length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', paddingLeft: 46 }}>
                {chips(p, t).map((c) => (
                  <span key={c} className="files-badge">{c}</span>
                ))}
              </div>
            )}

            {(errors.length > 0 || warnings.length > 0) && (
              <ul data-testid={`plugin-issues-${p.id}`} style={{ margin: 0, paddingLeft: 62, fontSize: 12, display: 'flex', flexDirection: 'column', gap: 2 }}>
                {[...errors, ...warnings].map((i, idx) => (
                  <li key={idx} style={{ color: i.level === 'error' ? 'var(--danger-soft)' : 'var(--accent)' }}>
                    <AlertTriangle size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
                    <code>{i.field}</code>: {i.message}
                  </li>
                ))}
              </ul>
            )}

            {confirmRemove === p.id && (
              <div role="alertdialog" data-testid={`plugin-remove-confirm-${p.id}`} style={{ display: 'flex', alignItems: 'center', gap: 8, paddingLeft: 46, fontSize: 12.5 }}>
                <span style={{ flex: 1 }}>{t('s28.plugins.removeConfirm', { id: p.id })}</span>
                <button type="button" className="qv-btn" onClick={() => setConfirmRemove(null)}>{t('common.cancel')}</button>
                <button type="button" className="qv-btn qv-btn-accent" data-testid={`plugin-remove-yes-${p.id}`} onClick={() => { setConfirmRemove(null); void run(p.id, () => window.qoder.plugins.remove(p.id)); }}>
                  {t('s28.plugins.deleteAction')}
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
