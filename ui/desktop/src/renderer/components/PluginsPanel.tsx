import { useState } from 'react';
import { AlertTriangle, FolderOpen, MonitorUp, Puzzle, Trash2 } from 'lucide-react';
import type { PluginInfo, PluginsSnapshot } from '../../shared/plugins';
import { pluginMcpCommandAllowed } from '../../shared/plugins';
import { useAppStore } from '../store/appStore';
import { useMcpAppStore } from '../store/mcpAppStore';
import { confirmDialog } from './ui/ConfirmDialog';
import { Toggle } from './Toggle';

type Props = {
  snapshot: PluginsSnapshot | null;
  error: string | null;
  onChanged: (next: PluginsSnapshot) => void;
};

function chips(p: PluginInfo): string[] {
  const out: string[] = [];
  if (p.skills.length) out.push(`${p.skills.length} skill${p.skills.length > 1 ? 's' : ''}`);
  if (p.hasMcp) out.push('MCP');
  if (p.commands.length) out.push(`${p.commands.length} command${p.commands.length > 1 ? 's' : ''}`);
  if (p.hasHooks) out.push(p.hooksActive ? 'hooks · active' : 'hooks');
  if (p.hasUi) out.push('UI');
  return out;
}

/** S25 L-P1: what turning a plugin on will run, shown before the user approves it. */
function approvalItems(p: PluginInfo): string[] {
  const out: string[] = [];
  const mcp = p.manifest?.mcp;
  if (mcp) {
    const line = [mcp.command, ...(mcp.args ?? [])].join(' ');
    out.push(
      pluginMcpCommandAllowed(mcp.command)
        ? `Starts an MCP server: ${line}`
        : `Starts an MCP server with a command outside the usual runtimes — check it: ${line}`,
    );
  }
  if (p.hasHooks) out.push('Adds hooks that run on agent events');
  if (p.skills.length) out.push(`Adds ${p.skills.length} skill${p.skills.length > 1 ? 's' : ''}: ${p.skills.join(', ')}`);
  if (p.hasUi) out.push('Has a UI window');
  if (!out.length) out.push('Adds commands only');
  return out;
}

async function confirmPlugin(p: PluginInfo, action: 'register' | 'enable'): Promise<boolean> {
  return confirmDialog({
    title: action === 'register' ? `Register plugin ${p.id}?` : `Turn on plugin ${p.id}?`,
    body: p.needsApproval
      ? 'This plugin is on in settings.json, but its files were written or changed outside Skein. Nothing of it runs until you approve it.'
      : `From ${p.dir}`,
    items: approvalItems(p),
    confirmLabel: action === 'register' ? 'Register' : 'Turn on',
    testId: `plugin-approve-dialog-${p.id}`,
  });
}

export function PluginsPanel({ snapshot, error, onChanged }: Props) {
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

  if (error) return <div style={{ color: 'var(--danger-soft)', fontSize: 13 }}>{error}</div>;
  if (!snapshot) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="plugins-panel">
      <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>
        Local plugins in <code>{snapshot.pluginsDir}</code>. Registry: <code>installed_plugins.json</code>; on/off: <code>enabledPlugins</code> in{' '}
        <code>{snapshot.settingsPath}</code>.
        {!snapshot.hooksSupported && snapshot.hooksUnsupportedReason && <> {snapshot.hooksUnsupportedReason}</>}
      </div>

      {snapshot.plugins.length === 0 && (
        <div
          data-testid="plugins-empty"
          style={{ padding: 24, borderRadius: 12, border: '1px dashed var(--border-strong)', color: 'var(--text-muted)', fontSize: 13, textAlign: 'center' }}
        >
          No plugins yet. Create plugin opens a new task that builds one in the plugins folder.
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
                  {!p.registered && <span className="files-badge">not registered</span>}
                  {p.needsApproval && (
                    <span className="files-badge" data-testid={`plugin-needs-approval-${p.id}`} style={{ color: 'var(--accent)' }}>
                      needs approval
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {p.manifest?.description ?? 'Manifest has errors'}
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
                      <MonitorUp size={13} /> MCP App
                    </button>
                  )}
                  <button type="button" className="qv-btn" style={{ height: 30 }} data-testid={`plugin-open-ui-${p.id}`} onClick={() => void run(p.id, async () => {
                    const r = await window.qoder.plugins.openUi(p.id);
                    if (!r.ok) throw new Error(r.error ?? 'Cannot open UI');
                  })}>
                    <MonitorUp size={13} /> Open UI
                  </button>
                </>
              )}
              <button type="button" className="qv-btn" style={{ height: 30 }} title="Open folder" aria-label={`Open folder of ${p.id}`} data-testid={`plugin-open-dir-${p.id}`} onClick={() => void window.qoder.plugins.openDir(p.id)}>
                <FolderOpen size={13} />
              </button>
              <button type="button" className="qv-btn" style={{ height: 30 }} title="Delete plugin" aria-label={`Delete ${p.id}`} data-testid={`plugin-remove-${p.id}`} onClick={() => setConfirmRemove(p.id)}>
                <Trash2 size={13} />
              </button>
              {p.needsApproval && (
                <button
                  type="button"
                  className="qv-btn qv-btn-accent"
                  style={{ height: 30 }}
                  data-testid={`plugin-approve-${p.id}`}
                  disabled={busy === p.id}
                  onClick={() => void run(p.id, async () => ((await confirmPlugin(p, 'enable')) ? window.qoder.plugins.setEnabled(p.id, true) : undefined))}
                >
                  Review &amp; approve
                </button>
              )}
              {p.registered ? (
                <Toggle
                  checked={p.enabled && !p.needsApproval}
                  disabled={busy === p.id || (!p.valid && !p.enabled)}
                  onChange={(v: boolean) =>
                    void run(p.id, async () => (v && !(await confirmPlugin(p, 'enable')) ? undefined : window.qoder.plugins.setEnabled(p.id, v)))
                  }
                  ariaLabel={`Enable ${p.id}`}
                  testId={`plugin-toggle-${p.id}`}
                />
              ) : (
                <button type="button" className="qv-btn qv-btn-accent" style={{ height: 30 }} data-testid={`plugin-register-${p.id}`} disabled={busy === p.id} onClick={() => void run(p.id, async () => ((await confirmPlugin(p, 'register')) ? window.qoder.plugins.register(p.id) : undefined))}>
                  Register
                </button>
              )}
            </div>

            {chips(p).length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', paddingLeft: 46 }}>
                {chips(p).map((c) => (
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
                <span style={{ flex: 1 }}>Delete {p.id}? Its folder goes to the Recycle Bin and it leaves the registry.</span>
                <button type="button" className="qv-btn" onClick={() => setConfirmRemove(null)}>Cancel</button>
                <button type="button" className="qv-btn qv-btn-accent" data-testid={`plugin-remove-yes-${p.id}`} onClick={() => { setConfirmRemove(null); void run(p.id, () => window.qoder.plugins.remove(p.id)); }}>
                  Delete
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
