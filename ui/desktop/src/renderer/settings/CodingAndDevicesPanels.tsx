import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  Database,
  Eye,
  GitBranch,
  GitFork,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { WorkspaceScanResult } from '../../shared/ipc';
import { worktreeErrorCode, type WorktreeRecord, type WorktreeSnapshot } from '../../shared/worktrees';
import { Toggle } from '../components/Toggle';
import { confirmDialog } from '../components/ui/ConfirmDialog';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { cleanBridgeError, worktreeErrorMessage } from '../utils/worktreeMessages';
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
        <SettingRow title={t('s24i.codingAndDevicesPanels.branchPrefix')} desc={t('s24i.codingAndDevicesPanels.sentToTheAgentWith')}>
          <input
            className="qv-input"
            style={{ width: 200 }}
            placeholder="qoder/"
            data-testid="settings-git-branch-prefix"
            value={settings.git.branchPrefix}
            onChange={(e) => void update({ git: { branchPrefix: e.target.value } })}
          />
        </SettingRow>
        <div style={{ padding: '14px 18px' }}>
          <div style={{ fontSize: 13.5, fontWeight: 500, marginBottom: 4 }}>{t('s24i.codingAndDevicesPanels.customCommitInstructions')}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
            Sent to the agent with every turn and used when it writes commit messages
          </div>
          <textarea
            className="qv-textarea"
            rows={3}
            style={{ width: '100%' }}
            placeholder={t('s24i.codingAndDevicesPanels.useConventionalCommitsFeatFix')}
            data-testid="settings-git-commit-instructions"
            value={settings.git.commitInstructions}
            onChange={(e) => void update({ git: { commitInstructions: e.target.value } })}
          />
        </div>
      </div>

      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ ...sectionTitleStyle, marginBottom: 0 }}>{t('s24i.codingAndDevicesPanels.repositoryStatus')}</span>
          <button
            type="button"
            className="qv-btn"
            disabled={!activePath || checking}
            title={activePath ? undefined : 'Open a task in a workspace first'}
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
                : !activePath
                  ? 'Open a task in a workspace to check its repository'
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
  const [snapshot, setSnapshot] = useState<WorktreeSnapshot | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const pushToast = useAppStore((s) => s.pushToast);
  const markTaskArchived = useSessionStore((s) => s.markTaskArchived);

  const wt = settings.worktrees;

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const snap = await window.qoder.worktrees.snapshot();
      setSnapshot(snap);
    } catch {
      setSnapshot({ worktrees: [], root: '' });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleScan = async (): Promise<void> => {
    if (!activePath) return;
    setScanning(true);
    try {
      setScan(await window.qoder.settings.scanWorkspace(activePath));
    } finally {
      setScanning(false);
    }
  };

  const performDelete = async (rec: WorktreeRecord, backup: boolean): Promise<void> => {
    setBusyId(rec.id);
    try {
      const res = await window.qoder.worktrees.remove({ id: rec.id, backup });
      if (res.archivedTaskId) markTaskArchived(res.archivedTaskId);
      pushToast(
        t(res.backedUp ? 's22a.worktrees.settings.backupDeletedToast' : 's22a.worktrees.settings.deletedToast'),
        'success',
      );
      await refresh();
    } catch (err) {
      const code = worktreeErrorCode(cleanBridgeError(err));
      if (code === 'WORKTREE_DIRTY' && !backup) {
        const ok = await confirmDialog({
          title: t('s22a.worktrees.settings.dirtyTitle'),
          body: (
            <span style={{ whiteSpace: 'pre-wrap' }}>
              {t('s22a.worktrees.settings.dirtyBody', { path: rec.path, id: rec.id })}
            </span>
          ),
          confirmLabel: t('s22a.worktrees.settings.backupAndDelete'),
          danger: true,
          testId: 'worktree-dirty-dialog',
        });
        if (ok) await performDelete(rec, true);
        return;
      }
      pushToast(worktreeErrorMessage(t, err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (rec: WorktreeRecord): Promise<void> => {
    const ok = await confirmDialog({
      title: t('s22a.worktrees.settings.deleteTitle', { name: rec.name }),
      body: (
        <span style={{ whiteSpace: 'pre-wrap' }}>
          {t('s22a.worktrees.settings.deleteBody', { path: rec.path, branch: rec.branch })}
        </span>
      ),
      confirmLabel: t('s22a.worktrees.settings.deleteConfirm'),
      danger: true,
      testId: 'worktree-delete-dialog',
    });
    if (!ok) return;
    await performDelete(rec, false);
  };

  const handleRestore = async (rec: WorktreeRecord): Promise<void> => {
    setBusyId(rec.id);
    try {
      await window.qoder.worktrees.restore(rec.id);
      pushToast(t('s22a.worktrees.settings.restoredToast'), 'success');
      await refresh();
    } catch (err) {
      pushToast(worktreeErrorMessage(t, err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const activeRecords = (snapshot?.worktrees ?? []).filter((r) => r.status === 'active');
  const backupRecords = (snapshot?.worktrees ?? []).filter((r) => r.status === 'removed');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }} data-testid="settings-page-worktrees">
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.worktrees')}</h1>

      <div style={cardStyle}>
        <SettingRow
          title={t('s24i.codingAndDevicesPanels.fetchUpstreamBeforeCreatingWorktrees')}
          desc={t('s24i.codingAndDevicesPanels.ensureNewlyBranchedWorktreesStart')}
        >
          <Toggle
            checked={wt.fetchUpstream}
            testId="worktrees-fetch-toggle"
            ariaLabel={t('s24i.codingAndDevicesPanels.fetchUpstreamBeforeCreatingWorktrees')}
            onChange={(v) => void update({ worktrees: { fetchUpstream: v } })}
          />
        </SettingRow>
        <SettingRow
          title={t('s24i.codingAndDevicesPanels.autoDeleteIdleWorktrees')}
          desc={t('s24i.codingAndDevicesPanels.pruneEphemeralTaskWorktreesWhen')}
        >
          <Toggle
            checked={wt.autoDelete}
            testId="worktrees-autodelete-toggle"
            ariaLabel={t('s24i.codingAndDevicesPanels.autoDeleteIdleWorktrees')}
            onChange={(v) => void update({ worktrees: { autoDelete: v } })}
          />
        </SettingRow>
        <SettingRow title={t('s24i.codingAndDevicesPanels.worktreeLimit')} desc={t('s24i.codingAndDevicesPanels.maximumTrackedWorktreesPerRepository')} last>
          <input
            type="number"
            min={1}
            max={50}
            className="qv-input"
            data-testid="worktrees-limit-input"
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
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
          <div>
            <div style={{ ...sectionTitleStyle, marginBottom: 2 }}>{t('s22a.worktrees.settings.managedTitle')}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('s22a.worktrees.settings.managedDesc')}</div>
          </div>
          <button
            type="button"
            className="qv-btn"
            data-testid="worktrees-refresh"
            onClick={() => void refresh()}
            style={{ flexShrink: 0 }}
          >
            <RefreshCw size={13} /> {t('s22a.worktrees.settings.refresh')}
          </button>
        </div>
        <div style={cardStyle} data-testid="worktrees-managed-list">
          {!snapshot || activeRecords.length + backupRecords.length === 0 ? (
            <div
              data-testid="worktrees-empty"
              style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}
            >
              {t('s22a.worktrees.settings.empty')}
            </div>
          ) : (
            <>
              {activeRecords.map((rec, idx) => (
                <SettingRow
                  key={rec.id}
                  icon={<GitFork size={14} />}
                  title={
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span data-testid={`worktree-row-${rec.id}`} data-status="active" data-path={rec.path} data-branch={rec.branch}>
                        {rec.name}
                      </span>
                      <code style={{ fontSize: 11, color: 'var(--accent)', fontFamily: 'var(--font-mono)' }}>{rec.branch}</code>
                      <span className="qv-badge-beta" style={{ background: 'var(--ok-dim)', color: 'var(--ok)' }}>
                        {t('s22a.worktrees.settings.active')}
                      </span>
                    </span>
                  }
                  desc={
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <code style={{ fontSize: 11.5, fontFamily: 'var(--font-mono)', wordBreak: 'break-all' }}>{rec.path}</code>
                      <span style={{ fontSize: 11.5 }}>
                        {rec.taskId ? t('s22a.worktrees.settings.taskLinked', { id: rec.taskId }) : t('s22a.worktrees.settings.noTask')} ·{' '}
                        {t('s22a.worktrees.settings.created', { time: new Date(rec.createdAt).toLocaleString() })}
                      </span>
                    </span>
                  }
                  last={idx === activeRecords.length - 1 && backupRecords.length === 0}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="qv-btn"
                      data-testid={`worktrees-reveal-${rec.id}`}
                      disabled={busyId === rec.id}
                      onClick={() => void window.qoder.worktrees.reveal(rec.id)}
                    >
                      <Eye size={13} /> {t('s22a.worktrees.settings.reveal')}
                    </button>
                    <button
                      type="button"
                      className="qv-btn"
                      data-testid={`worktrees-delete-${rec.id}`}
                      disabled={busyId === rec.id}
                      style={{ color: 'var(--danger-soft)' }}
                      onClick={() => void handleDelete(rec)}
                    >
                      <Trash2 size={13} /> {t('s22a.worktrees.settings.delete')}
                    </button>
                  </span>
                </SettingRow>
              ))}
              {backupRecords.map((rec, idx) => (
                <SettingRow
                  key={rec.id}
                  icon={<GitFork size={14} />}
                  title={
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span data-testid={`worktree-row-${rec.id}`} data-status="removed" data-path={rec.path} data-branch={rec.branch}>
                        {rec.name}
                      </span>
                      <code style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{rec.branch}</code>
                      <span className="qv-badge-beta">{t('s22a.worktrees.settings.backup')}</span>
                    </span>
                  }
                  desc={
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <code style={{ fontSize: 11.5, fontFamily: 'var(--font-mono)', wordBreak: 'break-all' }}>{rec.path}</code>
                      <span style={{ fontSize: 11.5, wordBreak: 'break-all' }}>
                        {rec.backupRef}
                        {rec.patchPath ? ` · ${rec.patchPath}` : ''}
                      </span>
                    </span>
                  }
                  last={idx === backupRecords.length - 1}
                >
                  <button
                    type="button"
                    className="qv-btn qv-btn-accent"
                    data-testid={`worktrees-restore-${rec.id}`}
                    disabled={busyId === rec.id}
                    title={t('s22a.worktrees.settings.restoreHint')}
                    onClick={() => void handleRestore(rec)}
                  >
                    <RotateCcw size={13} /> {t('s22a.worktrees.settings.restore')}
                  </button>
                </SettingRow>
              ))}
            </>
          )}
        </div>
      </div>

      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ ...sectionTitleStyle, marginBottom: 0 }}>{t('s24i.codingAndDevicesPanels.detectedGitWorktrees')}</span>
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
          title={t('s24i.codingAndDevicesPanels.enableLocalWorkspaceIndex')}
          desc={t('s24i.codingAndDevicesPanels.maintainAFastLocalSymbol')}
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
            title={!activePath ? 'Open a task in a workspace first' : !settings.workspaceIndex.enabled ? 'Workspace indexing is turned off' : undefined}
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
                : !activePath
                  ? 'Open a task in a workspace to index it'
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
      pushToast(t('s24i.misc.scanPickFolder'), 'info');
      return;
    }
    setScanning(true);
    try {
      const res = await window.qoder.settings.scanWorkspace(activePath);
      setScan(res);
      pushToast(
        t('s24i.misc.scanDone', { findings: res.securityFindings.length, files: res.indexedFiles }),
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
            <ShieldCheck size={14} /> {scanning ? t('s24i.misc.scanning') : t('s24i.misc.runScan')}
          </button>
        </div>
        <p style={{ margin: '6px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
          Qoder embeds security into your development workflow with three-tier progressive scanning and automatic fixes.
        </p>
      </div>

      <div>
        <div style={sectionTitleStyle}>{t('s24i.codingAndDevicesPanels.scanningTiers')}</div>
        <div style={cardStyle}>
          <SettingRow
            icon={<ShieldCheck size={14} />}
            title={
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <span>{t('s24i.codingAndDevicesPanels.staticCheck')}</span>
                <span className="qv-badge-beta">{t('s24i.codingAndDevicesPanels.free')}</span>
              </span>
            }
            desc={t('s24i.codingAndDevicesPanels.detectUnsafeExecutionPatternsAnd')}
          >
            <Toggle
              checked={sec.staticCheckEnabled}
              onChange={(v) => void update({ security: { scan: { staticCheckEnabled: v } } })}
            />
          </SettingRow>
          <SettingRow
            icon={<ShieldCheck size={14} />}
            title={t('s24i.codingAndDevicesPanels.lightweightScan')}
            desc={t('s24i.codingAndDevicesPanels.fastRegexPassForApi')}
          >
            <Toggle
              checked={sec.lightweightScanEnabled}
              onChange={(v) => void update({ security: { scan: { lightweightScanEnabled: v } } })}
            />
          </SettingRow>
          <SettingRow
            icon={<ShieldCheck size={14} />}
            title={t('s24i.codingAndDevicesPanels.deepScan')}
            desc={t('s24i.codingAndDevicesPanels.inspectShellExecutionOptionsAnd')}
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
              <div style={{ padding: 20, display: 'flex', alignItems: 'center', gap: 8, color: 'var(--ok)', fontSize: 13 }}>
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
                      color: f.severity === 'high' ? 'var(--danger-soft)' : 'var(--accent)',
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
