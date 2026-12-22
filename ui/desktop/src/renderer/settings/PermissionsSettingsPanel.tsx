import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { PermissionAuditEntryDto } from '../../shared/tools';
import { confirmDialog } from '../components/ui/ConfirmDialog';
import { LoadingState } from '../components/ui/LoadingState';
import { useAppStore } from '../store/appStore';
import { SettingRow, cardStyle, sectionTitleStyle, type SettingsPanelProps } from './SettingsPrimitives';
import { Select } from '../components/ui/Select';

type Preset = 'askEveryTime' | 'autoApprove' | 'fullAccess';
type Policy = 'allow' | 'ask' | 'deny';

const PRESETS: Preset[] = ['askEveryTime', 'autoApprove', 'fullAccess'];
const POLICIES: Policy[] = ['allow', 'ask', 'deny'];

/** S24: Settings → Permissions. Default preset, approval timeout, per-tool policies and the audit log. */
export const PermissionsSettingsPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t, i18n } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const perms = settings.permissions;
  const [newTool, setNewTool] = useState('');
  const [newPolicy, setNewPolicy] = useState<Policy>('ask');
  const [audit, setAudit] = useState<PermissionAuditEntryDto[] | null>(null);
  const [timeoutDraft, setTimeoutDraft] = useState(String(perms.approvalTimeoutSec));

  const loadAudit = useCallback(async () => {
    try {
      setAudit(await window.qoder.tools.auditList());
    } catch {
      setAudit([]);
    }
  }, []);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  useEffect(() => setTimeoutDraft(String(perms.approvalTimeoutSec)), [perms.approvalTimeoutSec]);

  const setPreset = async (preset: Preset) => {
    if (preset === 'fullAccess') {
      const ok = await confirmDialog({
        title: t('s24.permissions.fullAccessTitle'),
        body: t('s24.permissions.fullAccessBody'),
        confirmLabel: t('s24.permissions.fullAccessConfirm'),
        danger: true,
        testId: 'confirm-full-access',
      });
      if (!ok) return;
    }
    await update({ permissions: { defaultPreset: preset } });
    pushToast(t('s24.permissions.saved'), 'success');
  };

  const savePolicies = async (next: Record<string, Policy>) => {
    try {
      await window.qoder.tools.setToolPolicies(next);
      pushToast(t('s24.permissions.saved'), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const addPolicy = async () => {
    const name = newTool.trim().toLowerCase();
    if (!/^[\w.:-]{1,120}$/.test(name)) {
      pushToast(t('s24.permissions.badTool'), 'error');
      return;
    }
    await savePolicies({ ...perms.toolPolicies, [name]: newPolicy });
    setNewTool('');
  };

  const removePolicy = async (name: string) => {
    const next = { ...perms.toolPolicies };
    delete next[name];
    await savePolicies(next);
  };

  const commitTimeout = async () => {
    const n = Number(timeoutDraft);
    if (!Number.isInteger(n) || n < 0 || n > 86400) {
      pushToast(t('s24.permissions.badTimeout'), 'error');
      setTimeoutDraft(String(perms.approvalTimeoutSec));
      return;
    }
    if (n === perms.approvalTimeoutSec) return;
    await update({ permissions: { approvalTimeoutSec: n } });
    pushToast(t('s24.permissions.saved'), 'success');
  };

  const clearAudit = async () => {
    const ok = await confirmDialog({
      title: t('s24.permissions.clearAuditTitle'),
      body: t('s24.permissions.clearAuditBody'),
      confirmLabel: t('s24.permissions.clearAudit'),
      danger: true,
      testId: 'confirm-clear-audit',
    });
    if (!ok) return;
    await window.qoder.tools.auditClear();
    await loadAudit();
    pushToast(t('s24.permissions.auditCleared'), 'success');
  };

  const policyEntries = Object.entries(perms.toolPolicies).sort(([a], [b]) => a.localeCompare(b));
  const fmt = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'short', timeStyle: 'medium' });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }} data-testid="settings-permissions">
      <h1 className="s28-settings-h1">{t('settings.pages.permissions')}</h1>
      <section>
        <div style={sectionTitleStyle}>{t('s24.permissions.defaultsTitle')}</div>
        <div style={cardStyle}>
          <SettingRow title={t('s24.permissions.defaultPreset')} desc={t('s24.permissions.defaultPresetDesc')}>
            <Select
              className="qv-select"
              data-testid="permissions-default-preset"
              aria-label={t('s24.permissions.defaultPreset')}
              value={perms.defaultPreset}
              onChange={(e) => void setPreset(e.target.value as Preset)}
            >
              {PRESETS.map((p) => (
                <option key={p} value={p}>
                  {t(`s24.permissions.preset.${p}`)}
                </option>
              ))}
            </Select>
          </SettingRow>
          <SettingRow title={t('s24.permissions.timeout')} desc={t('s24.permissions.timeoutDesc')} last>
            <input
              className="qv-input"
              type="number"
              min={0}
              max={86400}
              style={{ width: 96 }}
              data-testid="permissions-timeout"
              aria-label={t('s24.permissions.timeout')}
              value={timeoutDraft}
              onChange={(e) => setTimeoutDraft(e.target.value)}
              onBlur={() => void commitTimeout()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void commitTimeout();
              }}
            />
          </SettingRow>
        </div>
      </section>

      <section>
        <div style={sectionTitleStyle}>{t('s24.permissions.policiesTitle')}</div>
        <div style={{ ...cardStyle, padding: 'var(--space-3) var(--space-4)' }}>
          <p style={{ margin: '0 0 var(--space-3)', fontSize: 12, color: 'var(--text-muted)' }}>{t('s24.permissions.policiesDesc')}</p>
          {policyEntries.length === 0 ? (
            <div className="s28-empty-row" style={{ paddingInline: 0 }} data-testid="permissions-policies-empty">
              {t('s24.permissions.policiesEmpty')}
            </div>
          ) : (
            <ul className="qv-policy-list" data-testid="permissions-policies">
              {policyEntries.map(([name, policy]) => (
                <li key={name} className="qv-policy-item" data-testid={`permissions-policy-${name}`}>
                  <code>{name}</code>
                  <Select
                    className="qv-select"
                    aria-label={`${t('s24.permissions.policy')}: ${name}`}
                    value={policy}
                    onChange={(e) => void savePolicies({ ...perms.toolPolicies, [name]: e.target.value as Policy })}
                  >
                    {POLICIES.map((p) => (
                      <option key={p} value={p}>
                        {t(`s24.permissions.policyValue.${p}`)}
                      </option>
                    ))}
                  </Select>
                  <button
                    type="button"
                    className="qv-btn qv-btn-ghost"
                    aria-label={`${t('s24.permissions.remove')}: ${name}`}
                    data-testid={`permissions-policy-remove-${name}`}
                    onClick={() => void removePolicy(name)}
                  >
                    <Trash2 size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="qv-policy-add">
            <input
              className="qv-input"
              data-testid="permissions-new-tool"
              placeholder={t('s24.permissions.toolPlaceholder')}
              aria-label={t('s24.permissions.toolPlaceholder')}
              value={newTool}
              onChange={(e) => setNewTool(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void addPolicy();
              }}
            />
            <Select
              className="qv-select"
              data-testid="permissions-new-policy"
              aria-label={t('s24.permissions.policy')}
              value={newPolicy}
              onChange={(e) => setNewPolicy(e.target.value as Policy)}
            >
              {POLICIES.map((p) => (
                <option key={p} value={p}>
                  {t(`s24.permissions.policyValue.${p}`)}
                </option>
              ))}
            </Select>
            <button type="button" className="qv-btn" data-testid="permissions-add-policy" disabled={!newTool.trim()} onClick={() => void addPolicy()}>
              <Plus size={13} /> {t('s24.permissions.add')}
            </button>
          </div>
        </div>
      </section>

      <section>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={sectionTitleStyle}>{t('s24.permissions.auditTitle')}</div>
          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <button type="button" className="qv-btn qv-btn-ghost" data-testid="permissions-audit-refresh" onClick={() => void loadAudit()}>
              <RefreshCw size={13} /> {t('s24.permissions.refresh')}
            </button>
            <button
              type="button"
              className="qv-btn qv-btn-outline-danger"
              data-testid="permissions-audit-clear"
              disabled={!audit || audit.length === 0}
              onClick={() => void clearAudit()}
            >
              {t('s24.permissions.clearAudit')}
            </button>
          </div>
        </div>
        <div style={cardStyle}>
          {audit === null ? (
            <LoadingState testId="permissions-loading" label={t('s24.permissions.loading')} skeletonLines={2} />
          ) : audit.length === 0 ? (
            <div className="qv-audit-empty" data-testid="permissions-audit-empty">
              {t('s24.permissions.auditEmpty')}
            </div>
          ) : (
            <table className="qv-audit-table" data-testid="permissions-audit">
              <thead>
                <tr>
                  <th>{t('s24.permissions.colTime')}</th>
                  <th>{t('s24.permissions.colTool')}</th>
                  <th>{t('s24.permissions.colOutcome')}</th>
                  <th>{t('s24.permissions.colReason')}</th>
                </tr>
              </thead>
              <tbody>
                {[...audit].reverse().slice(0, 200).map((e, i) => (
                  <tr key={`${e.ts}-${i}`} data-outcome={e.outcome}>
                    <td>{fmt.format(new Date(e.ts))}</td>
                    <td>
                      <code>{e.toolName}</code>
                      {e.summary && <div className="qv-audit-summary">{e.summary}</div>}
                    </td>
                    <td>{t(`s24.permissions.outcome.${e.outcome}`)}</td>
                    <td lang="en">{e.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
};
