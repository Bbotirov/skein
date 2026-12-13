import { confirmDialog } from '../components/ui/ConfirmDialog';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2, Save, Search, Brain, BookText, Cpu, Pencil, Bot } from 'lucide-react';
import type { EngineStatusDto } from '../../shared/ipc';
import { validateRulesContent, type MemoryEntry, type MemoryScope, type RuleDoc } from '../../shared/knowledge';
import type { AppSettings } from '../../shared/settings';
import type { LocalSubagentProfile } from '../../shared/subagents';
import { useSessionStore } from '../store/sessionStore';
import { Toggle } from '../components/Toggle';
import { useAppStore } from '../store/appStore';
import { cardStyle, lastRowStyle, rowStyle, SettingRow } from './SettingsPrimitives';
import { Select } from '../components/ui/Select';

export const MemoryAndRulesPanel: React.FC<{
  settings: AppSettings;
  update: (patch: Record<string, unknown>) => Promise<unknown>;
  activeCwd?: string;
}> = ({ settings, update, activeCwd }) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);

  const [scopeFilter, setScopeFilter] = useState<'all' | MemoryScope>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [memories, setMemories] = useState<MemoryEntry[]>([]);
  const [showNewForm, setShowNewForm] = useState(false);
  const [editingSlug, setEditingSlug] = useState<string | undefined>(undefined);

  const [newScope, setNewScope] = useState<MemoryScope>('global');
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('specification');
  const [newSummary, setNewSummary] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newSource, setNewSource] = useState('manual');

  const effectiveCwd = useSessionStore(
    (s) =>
      activeCwd ??
      s.workspaces.find((w) => w.id === s.activeWorkspaceId)?.path ??
      s.tasks.find((x) => x.id === s.activeTaskId)?.cwd,
  );
  const [rulesDocs, setRulesDocs] = useState<RuleDoc[]>([]);
  const [globalRulesDraft, setGlobalRulesDraft] = useState('');
  const [projectRulesDraft, setProjectRulesDraft] = useState('');
  const [savingRules, setSavingRules] = useState(false);
  const [savingProjectRules, setSavingProjectRules] = useState(false);
  const [showInfluencePreview, setShowInfluencePreview] = useState(true);

  const reloadKnowledge = useCallback(async () => {
    if (!window.qoder?.knowledge) return;
    const [mems, docs] = await Promise.all([
      searchQuery.trim()
        ? window.qoder.knowledge.searchMemories(searchQuery.trim(), effectiveCwd)
        : window.qoder.knowledge.listMemories(scopeFilter === 'all' ? undefined : scopeFilter, effectiveCwd),
      window.qoder.knowledge.loadRules(effectiveCwd),
    ]);
    setMemories(
      scopeFilter === 'all' ? mems : mems.filter((m) => m.scope === scopeFilter),
    );
    setRulesDocs(docs);
    const gDoc = docs.find((d) => d.source === 'global');
    setGlobalRulesDraft(gDoc?.content ?? '');
    const pRoot = docs.find((d) => d.source === 'project' && (!d.relPath || d.relPath === 'AGENTS.md'));
    setProjectRulesDraft(pRoot?.content ?? '');
  }, [effectiveCwd, scopeFilter, searchQuery]);

  useEffect(() => {
    void reloadKnowledge();
  }, [reloadKnowledge]);

  const handleSaveMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim() || !window.qoder?.knowledge) return;
    await window.qoder.knowledge.saveMemory({
      ...(editingSlug ? { slug: editingSlug } : {}),
      scope: newScope,
      title: newTitle.trim(),
      category: newCategory,
      summary: newSummary.trim() || newContent.trim().slice(0, 96),
      content: newContent.trim(),
      source: newSource.trim() || 'manual',
      cwd: effectiveCwd,
    });
    setEditingSlug(undefined);
    setNewTitle('');
    setNewSummary('');
    setNewContent('');
    setNewSource('manual');
    setShowNewForm(false);
    pushToast(t('memoryUi.savedToast'), 'success');
    await reloadKnowledge();
  };

  const handleStartEditMemory = (m: MemoryEntry) => {
    setEditingSlug(m.slug);
    setNewScope(m.scope);
    setNewTitle(m.title);
    setNewCategory(m.category);
    setNewSummary(m.summary);
    setNewContent(m.content);
    setNewSource(m.source ?? 'agent');
    setShowNewForm(true);
  };

  const handleDeleteMemory = async (m: MemoryEntry) => {
    if (!window.qoder?.knowledge) return;
    if (!(await confirmDialog({ title: t('s24.confirm.genericTitle'), body: t('common.confirmDeleteMemory', { name: m.slug }), confirmLabel: t('s24.confirm.actionDelete'), danger: true }))) return;
    await window.qoder.knowledge.deleteMemory(m.slug, m.scope, effectiveCwd);
    pushToast(t('s24.confirm.memoryDeleted', { name: m.slug }), 'info');
    await reloadKnowledge();
  };

  const handleSaveGlobalRules = async () => {
    if (!window.qoder?.knowledge) return;
    setSavingRules(true);
    try {
      await window.qoder.knowledge.saveGlobalRules(globalRulesDraft);
      pushToast(t('memoryUi.rulesSavedToast'), 'success');
      await reloadKnowledge();
    } finally {
      setSavingRules(false);
    }
  };

  const handleSaveProjectRules = async () => {
    if (!window.qoder?.knowledge || !effectiveCwd) return;
    setSavingProjectRules(true);
    try {
      await window.qoder.knowledge.saveProjectRules(effectiveCwd, projectRulesDraft);
      pushToast(t('memoryUi.projectRulesSavedToast'), 'success');
      await reloadKnowledge();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSavingProjectRules(false);
    }
  };

  const globalValidation = validateRulesContent(globalRulesDraft);
  const projectValidation = validateRulesContent(projectRulesDraft);
  const combinedPreview = [
    globalRulesDraft.trim() ? `# Global Skein Rules\n${globalRulesDraft.trim()}` : '',
    projectRulesDraft.trim() ? `# Project Rules (AGENTS.md)\n${projectRulesDraft.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.memory')}</h1>

      <div style={cardStyle}>
        <div style={rowStyle}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 500 }}>{t('memoryUi.globalTitle')}</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
              {t('memoryUi.globalDesc')}
            </div>
          </div>
          <Toggle checked={settings.autoMemoryEnabled} onChange={(v) => void update({ autoMemoryEnabled: v })} />
        </div>
        <div style={rowStyle}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 500 }}>{t('memoryUi.projectTitle')}</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
              {t('memoryUi.projectDesc')}
            </div>
          </div>
          <Toggle
            checked={settings.autoMemoryUserScopeEnabled}
            onChange={(v) => void update({ autoMemoryUserScopeEnabled: v })}
          />
        </div>
        <div style={lastRowStyle}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 500 }}>{t('memoryUi.backupTitle')}</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
              {t('memoryUi.backupDesc')}
            </div>
          </div>
          <Toggle
            checked={settings.memory.backup.enabled}
            onChange={(v) => void update({ memory: { backup: { enabled: v } } })}
          />
        </div>
      </div>

      {/* Memory Manager Card */}
      <div style={cardStyle}>
        <div style={{ ...rowStyle, justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Brain size={15} style={{ color: 'var(--accent)' }} />
            <span style={{ fontSize: 14, fontWeight: 600 }}>{t('memoryUi.storedTitle', { count: memories.length })}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {(['all', 'global', 'project'] as const).map((sc) => (
              <button
                key={sc}
                type="button"
                data-testid={`memory-scope-${sc}`}
                aria-pressed={scopeFilter === sc}
                className="qv-btn"
                style={{
                  height: 28,
                  padding: '0 10px',
                  background: scopeFilter === sc ? 'var(--bg-active)' : undefined,
                  color: scopeFilter === sc ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
                onClick={() => setScopeFilter(sc)}
              >
                {sc === 'all' ? t('memoryUi.scopeAll') : sc === 'global' ? t('memoryUi.scopeGlobal') : t('memoryUi.scopeProject')}
              </button>
            ))}
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search size={13} style={{ position: 'absolute', left: 9, color: 'var(--text-muted)' }} />
              <input
                data-testid="memory-search-input"
                className="qv-input"
                style={{ height: 28, width: 170, paddingLeft: 28 }}
                placeholder={t('memoryUi.searchPlaceholder')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <button
              type="button"
              data-testid="memory-new-btn"
              className="qv-btn qv-btn-primary"
              style={{ height: 28 }}
              onClick={() => {
                setEditingSlug(undefined);
                setNewTitle('');
                setNewSummary('');
                setNewContent('');
                setNewSource('manual');
                setShowNewForm((v) => !v);
              }}
            >
              <Plus size={13} />
              <span>{t('memoryUi.newMemory')}</span>
            </button>
          </div>
        </div>

        {showNewForm && (
          <form
            data-testid="memory-form"
            onSubmit={(e) => void handleSaveMemory(e)}
            style={{
              padding: '14px 18px',
              borderBottom: '1px solid var(--border-subtle)',
              background: 'var(--bg-app)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', gap: 8 }}>
              <Select
                data-testid="memory-form-scope"
                className="qv-select"
                style={{ width: 120 }}
                value={newScope}
                disabled={Boolean(editingSlug)}
                onChange={(e) => setNewScope(e.target.value as MemoryScope)}
              >
                <option value="global">{t('memoryUi.scopeGlobal')}</option>
                <option value="project">{t('memoryUi.scopeProject')}</option>
              </Select>
              <input
                data-testid="memory-form-title"
                className="qv-input"
                style={{ flex: 1 }}
                placeholder={t('memoryUi.titlePlaceholder')}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
              />
              <Select
                data-testid="memory-form-category"
                className="qv-select"
                style={{ width: 150 }}
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
              >
                <option value="specification">specification</option>
                <option value="user_profile">user_profile</option>
                <option value="user_habit">user_habit</option>
                <option value="preferences">preferences</option>
                <option value="project_facts">project_facts</option>
                <option value="fact">fact</option>
                <option value="lesson">lesson</option>
              </Select>
            </div>
            <input
              data-testid="memory-form-summary"
              className="qv-input"
              placeholder={t('memoryUi.summaryPlaceholder')}
              value={newSummary}
              onChange={(e) => setNewSummary(e.target.value)}
            />
            <input
              data-testid="memory-form-source"
              className="qv-input"
              placeholder={t('memoryUi.sourcePlaceholder')}
              value={newSource}
              onChange={(e) => setNewSource(e.target.value)}
            />
            <textarea
              data-testid="memory-form-content"
              className="qv-textarea"
              rows={3}
              placeholder={t('memoryUi.contentPlaceholder')}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="qv-btn"
                onClick={() => {
                  setEditingSlug(undefined);
                  setShowNewForm(false);
                }}
              >
                {t('common.cancel')}
              </button>
              <button type="submit" data-testid="memory-form-save" className="qv-btn qv-btn-primary">
                <Save size={13} />
                <span>{editingSlug ? t('memoryUi.updateMemory') : t('memoryUi.saveMemory')}</span>
              </button>
            </div>
          </form>
        )}

        {memories.length === 0 ? (
          <div style={{ padding: '16px 18px', fontSize: 12.5, color: 'var(--text-faint)' }}>
            {t('memoryUi.empty')}
          </div>
        ) : (
          <div>
            {memories.map((m, idx) => (
              <div
                key={`${m.scope}-${m.slug}`}
                data-testid={`memory-item-${m.slug}`}
                style={{
                  padding: '12px 18px',
                  borderBottom: idx === memories.length - 1 ? 'none' : '1px solid var(--border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13.5, fontWeight: 500 }}>{m.title}</span>
                    <span className="qv-badge-beta">{m.scope === 'global' ? t('memoryUi.scopeGlobal') : t('memoryUi.scopeProject')}</span>
                    <span style={{ fontSize: 11, color: 'var(--text-faint)' }}>{m.category}</span>
                    {m.source && (() => {
                      const srcLabel =
                        m.source === 'manual'
                          ? t('memoryUi.sourceManual')
                          : m.source === 'agent'
                            ? t('memoryUi.sourceAgent')
                            : m.source;
                      return (
                        <span
                          data-testid="memory-item-source"
                          title={t('memoryUi.sourceLabel', { source: srcLabel })}
                          style={{
                            fontSize: 11,
                            padding: '1px 6px',
                            borderRadius: 9999,
                            border: '1px solid var(--border-subtle)',
                            background: 'var(--bg-app)',
                            color: 'var(--text-muted)',
                            maxWidth: 180,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {srcLabel}
                        </span>
                      );
                    })()}
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--text-muted)',
                      marginTop: 2,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {m.summary}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    data-testid={`memory-edit-${m.slug}`}
                    className="qv-btn"
                    style={{ height: 28 }}
                    aria-label={t('memoryUi.editAria', { slug: m.slug })}
                    onClick={() => handleStartEditMemory(m)}
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    type="button"
                    data-testid={`memory-delete-${m.slug}`}
                    className="qv-btn"
                    style={{ height: 28, color: 'var(--danger-soft)' }}
                    aria-label={t('memoryUi.deleteAria', { slug: m.slug })}
                    onClick={() => void handleDeleteMemory(m)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Rules (AGENTS.md) Card */}
      <div style={cardStyle}>
        <div style={rowStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BookText size={15} style={{ color: 'var(--ok)' }} />
            <div>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{t('memoryUi.rulesTitle')}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {t('memoryUi.rulesDesc')}
              </div>
            </div>
          </div>
          <button
            type="button"
            data-testid="rules-save-btn"
            className="qv-btn qv-btn-primary"
            style={{ height: 30, whiteSpace: 'nowrap', flexShrink: 0 }}
            disabled={savingRules}
            onClick={() => void handleSaveGlobalRules()}
          >
            <Save size={13} />
            <span>{savingRules ? t('memoryUi.rulesSaving') : t('memoryUi.rulesSave')}</span>
          </button>
        </div>

        <div style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <textarea
            data-testid="rules-global-textarea"
            className="qv-textarea"
            rows={4}
            style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, lineHeight: 1.5 }}
            placeholder={t('memoryUi.rulesPlaceholder')}
            value={globalRulesDraft}
            onChange={(e) => setGlobalRulesDraft(e.target.value)}
          />

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              paddingTop: 4,
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <div>
              <div style={{ fontSize: 13, fontWeight: 600 }}>{t('memoryUi.projectRulesTitle')}</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                {effectiveCwd
                  ? t('memoryUi.activeWorkspaceRules', { path: `${effectiveCwd}/AGENTS.md` })
                  : t('memoryUi.projectRulesNoWorkspace')}
              </div>
            </div>
            <button
              type="button"
              data-testid="rules-project-save"
              className="qv-btn qv-btn-primary"
              style={{ height: 28, whiteSpace: 'nowrap', flexShrink: 0 }}
              disabled={savingProjectRules || !effectiveCwd}
              onClick={() => void handleSaveProjectRules()}
            >
              <Save size={12} />
              <span>{savingProjectRules ? t('memoryUi.rulesSaving') : t('memoryUi.projectRulesSave')}</span>
            </button>
          </div>

          <textarea
            data-testid="rules-project-textarea"
            className="qv-textarea"
            rows={4}
            style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, lineHeight: 1.5 }}
            disabled={!effectiveCwd}
            placeholder={t('memoryUi.projectRulesPlaceholder')}
            value={projectRulesDraft}
            onChange={(e) => setProjectRulesDraft(e.target.value)}
          />

          <div
            data-testid="rules-validation-summary"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              padding: '6px 10px',
              borderRadius: 6,
              background: 'var(--bg-raised)',
              border:
                !globalValidation.ok || !projectValidation.ok
                  ? '1px solid var(--warn)'
                  : '1px solid var(--border-subtle)',
              fontSize: 11.5,
              color: !globalValidation.ok || !projectValidation.ok ? 'var(--warn)' : 'var(--text-muted)',
            }}
          >
            <span>
              {t('memoryUi.validationStats', {
                globalChars: globalValidation.charCount,
                projectChars: projectValidation.charCount,
                warnings:
                  [...globalValidation.warnings, ...projectValidation.warnings]
                    .map((w) => t(`memoryUi.validationWarn.${w}`))
                    .join(', ') || t('memoryUi.validationOk'),
              })}
            </span>
            <button
              type="button"
              className="qv-btn"
              style={{ height: 24, fontSize: 11 }}
              onClick={() => setShowInfluencePreview((v) => !v)}
            >
              {showInfluencePreview ? t('memoryUi.hideInfluence') : t('memoryUi.showInfluence')}
            </button>
          </div>

          {showInfluencePreview && (
            <div
              data-testid="rules-influence-preview"
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: 'var(--bg-app)',
                border: '1px solid var(--border-subtle)',
                fontSize: 12,
              }}
            >
              <div style={{ color: 'var(--text-secondary)', fontWeight: 500, marginBottom: 4 }}>
                {t('memoryUi.influenceTitle')}
              </div>
              <pre style={{ margin: 0, whiteSpace: 'pre-wrap', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', maxHeight: 140, overflowY: 'auto' }}>
                {combinedPreview || t('memoryUi.influenceEmpty')}
              </pre>
            </div>
          )}

          {rulesDocs
            .filter((d) => d.source === 'project' && d.relPath && d.relPath !== 'AGENTS.md')
            .map((d) => (
              <div
                key={d.path}
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 12,
                }}
              >
                <div style={{ color: 'var(--text-secondary)', fontWeight: 500, marginBottom: 4 }}>
                  {t('memoryUi.activeWorkspaceRules', { path: d.path })}
                </div>
                <pre style={{ margin: 0, whiteSpace: 'pre-wrap', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                  {d.content.slice(0, 400)}
                </pre>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
};

export const AgentsSettingsPanel: React.FC = () => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const [engineStatus, setEngineStatus] = useState<EngineStatusDto | null>(null);
  const [profiles, setProfiles] = useState<LocalSubagentProfile[] | null>(null);
  const activeCwd = useSessionStore(
    (s) =>
      s.workspaces.find((w) => w.id === s.activeWorkspaceId)?.path ??
      s.tasks.find((x) => x.id === s.activeTaskId)?.cwd,
  );

  const [showForm, setShowForm] = useState(false);
  const [editingFile, setEditingFile] = useState<string | undefined>(undefined);
  const [editingOrigin, setEditingOrigin] = useState<string | undefined>(undefined);
  const [agentName, setAgentName] = useState('');
  const [agentDesc, setAgentDesc] = useState('');
  const [agentModel, setAgentModel] = useState('');
  const [agentInstructions, setAgentInstructions] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [savingAgent, setSavingAgent] = useState(false);

  const reloadProfiles = useCallback(async () => {
    if (!window.qoder?.subagents) return;
    try {
      const list = await window.qoder.subagents.listLocal(activeCwd);
      setProfiles(list);
    } catch {
      setProfiles([]);
    }
  }, [activeCwd]);

  useEffect(() => {
    void reloadProfiles();
  }, [reloadProfiles]);

  useEffect(() => {
    if (!window.qoder?.engine?.getStatus) return;
    void window.qoder.engine
      .getStatus()
      .then(setEngineStatus)
      .catch(() => undefined);
    return window.qoder.engine.onStateChanged?.(setEngineStatus);
  }, []);

  const [restarting, setRestarting] = useState(false);
  const running = Boolean(engineStatus?.running && engineStatus.runningEngine === 'goose');
  const supervisor = engineStatus?.supervisor;
  const statusLabel =
    supervisor === 'restarting' || restarting
      ? t('s25.engine.restarting')
      : supervisor === 'down'
        ? t('s25.engine.down')
        : running
          ? t('s25.engine.running')
          : engineStatus?.gooseAvailable === false
            ? t('s25.engine.missing')
            : t('s25.engine.ready');
  const restartEngine = async () => {
    setRestarting(true);
    try {
      setEngineStatus(await window.qoder.engine.restart());
    } catch {
      // the state event carries the error; the row shows it
    } finally {
      setRestarting(false);
    }
  };

  const resetForm = () => {
    setShowForm(false);
    setEditingFile(undefined);
    setEditingOrigin(undefined);
    setAgentName('');
    setAgentDesc('');
    setAgentModel('');
    setAgentInstructions('');
    setFormError(null);
  };

  const handleOpenNew = () => {
    setEditingFile(undefined);
    setEditingOrigin(undefined);
    setAgentName('');
    setAgentDesc('');
    setAgentModel('');
    setAgentInstructions('');
    setFormError(null);
    setShowForm((prev) => (editingFile ? true : !prev));
  };

  const handleStartEdit = (p: LocalSubagentProfile) => {
    setEditingFile(p.file);
    setEditingOrigin(p.origin);
    setAgentName(p.name);
    setAgentDesc(p.description ?? '');
    setAgentModel(p.model ?? '');
    setAgentInstructions(p.instructions ?? '');
    setFormError(null);
    setShowForm(true);
  };

  const handleSaveAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.qoder?.subagents || !activeCwd) return;
    const trimmedName = agentName.trim();
    if (!trimmedName) {
      setFormError(t('subagents.localErrorNameRequired'));
      return;
    }
    const slug = trimmedName
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-_]/g, '')
      .replace(/-+/g, '-')
      .replace(/^[-_]+|[-_]+$/g, '')
      .slice(0, 64);
    if (!slug) {
      setFormError(t('subagents.localErrorNameInvalid'));
      return;
    }
    const targetOrigin = editingOrigin ?? '.agents/agents';
    const duplicate = (profiles ?? []).some((p) => {
      if (editingFile && p.file === editingFile) return false;
      if (p.origin !== targetOrigin) return false;
      const pSlug = p.name
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9-_]/g, '')
        .replace(/-+/g, '-')
        .replace(/^[-_]+|[-_]+$/g, '')
        .slice(0, 64);
      return pSlug === slug || p.name.trim().toLowerCase() === trimmedName.toLowerCase();
    });
    if (duplicate) {
      setFormError(t('subagents.localErrorDuplicate'));
      return;
    }
    const trimmedInstructions = agentInstructions.trim();
    if (!trimmedInstructions) {
      setFormError(t('subagents.localErrorInstructionsRequired'));
      return;
    }

    setSavingAgent(true);
    setFormError(null);
    try {
      const saved = await window.qoder.subagents.saveLocal(
        {
          name: trimmedName,
          description: agentDesc.trim() || undefined,
          model: agentModel.trim() || undefined,
          instructions: trimmedInstructions,
          previousFile: editingFile,
          origin: editingOrigin,
        },
        activeCwd,
      );
      resetForm();
      pushToast(t('subagents.localSaved', { name: saved.name }), 'success');
      await reloadProfiles();
    } catch (err) {
      setFormError(err instanceof Error && err.message ? err.message : t('subagents.localErrorSaveFailed'));
    } finally {
      setSavingAgent(false);
    }
  };

  const handleDeleteAgent = async (p: LocalSubagentProfile) => {
    if (!window.qoder?.subagents || !activeCwd) return;
    const confirmed = await confirmDialog({
      title: t('s24.confirm.genericTitle'),
      body: t('subagents.localConfirmDelete', { name: p.name }),
      confirmLabel: t('s24.confirm.actionDelete'),
      danger: true,
    });
    if (!confirmed) return;
    await window.qoder.subagents.deleteLocal(p.file, activeCwd);
    if (editingFile === p.file) resetForm();
    pushToast(t('subagents.localDeleted', { name: p.name }), 'info');
    await reloadProfiles();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }} data-testid="settings-page-agent">
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.agent')}</h1>

      <div style={cardStyle} data-testid="agent-engine-card">
        <SettingRow
          icon={<Cpu size={15} style={{ color: 'var(--accent)' }} />}
          title={t('settings.agent.engineTitle')}
          desc={t('settings.agent.engineDesc')}
        >
          <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{t('settings.agent.engineGoose')}</span>
        </SettingRow>
        <SettingRow
          title={t('settings.agent.runtimeTitle')}
          desc={engineStatus?.dataRoot ?? ''}
          last={!engineStatus?.canRestart}
        >
          <span
            data-testid="agent-engine-status"
            style={{
              fontSize: 11.5,
              padding: '3px 8px',
              borderRadius: 6,
              background: 'var(--bg-app)',
              border: '1px solid var(--border-subtle)',
              color: engineStatus && !engineStatus.gooseAvailable ? 'var(--danger-soft)' : 'var(--text-secondary)',
            }}
          >
            {statusLabel}
            {engineStatus?.restarts ? ` · ${t('s25.engine.restarts', { count: engineStatus.restarts })}` : ''}
          </span>
        </SettingRow>
        {engineStatus?.canRestart && (
          <SettingRow
            title={t('s25.engine.restart')}
            desc={engineStatus.lastError ? `${t('s25.engine.restartDesc')} ${engineStatus.lastError}` : t('s25.engine.restartDesc')}
            last
          >
            <button
              type="button"
              className="qv-btn"
              data-testid="agent-engine-restart"
              disabled={restarting || supervisor === 'restarting'}
              onClick={() => void restartEngine()}
            >
              {t('s25.engine.restart')}
            </button>
          </SettingRow>
        )}
      </div>

      <div style={cardStyle} data-testid="local-subagents-card">
        <SettingRow
          icon={<Bot size={15} style={{ color: 'var(--accent)' }} />}
          title={t('subagents.localTitle')}
          desc={t('subagents.localDesc')}
          last={!showForm && (!profiles || profiles.length === 0) && Boolean(activeCwd)}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>{profiles?.length ?? 0}</span>
            <button
              type="button"
              data-testid="local-subagent-new-btn"
              className="qv-btn qv-btn-primary"
              style={{ height: 28 }}
              disabled={!activeCwd}
              title={!activeCwd ? t('subagents.localNoWorkspace') : t('subagents.localNew')}
              onClick={handleOpenNew}
            >
              <Plus size={13} />
              <span>{t('subagents.localNew')}</span>
            </button>
          </div>
        </SettingRow>

        {!activeCwd && (
          <div data-testid="local-subagents-no-workspace" style={{ ...lastRowStyle, fontSize: 12.5, color: 'var(--text-muted)' }}>
            {t('subagents.localNoWorkspace')}
          </div>
        )}

        {showForm && activeCwd && (
          <form
            data-testid="local-subagent-form"
            onSubmit={(e) => void handleSaveAgent(e)}
            style={{
              padding: '14px 18px',
              borderBottom: profiles && profiles.length > 0 ? '1px solid var(--border-subtle)' : 'none',
              background: 'var(--bg-app)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                data-testid="local-subagent-name"
                className="qv-input"
                style={{ flex: '1 1 200px' }}
                placeholder={t('subagents.localNamePlaceholder')}
                value={agentName}
                onChange={(e) => {
                  setAgentName(e.target.value);
                  if (formError) setFormError(null);
                }}
              />
              <input
                data-testid="local-subagent-model"
                className="qv-input"
                style={{ flex: '1 1 200px' }}
                placeholder={t('subagents.localModelPlaceholder')}
                value={agentModel}
                onChange={(e) => setAgentModel(e.target.value)}
              />
            </div>
            <input
              data-testid="local-subagent-description"
              className="qv-input"
              placeholder={t('subagents.localDescPlaceholder')}
              value={agentDesc}
              onChange={(e) => setAgentDesc(e.target.value)}
            />
            <textarea
              data-testid="local-subagent-instructions"
              className="qv-textarea"
              rows={4}
              placeholder={t('subagents.localInstructionsPlaceholder')}
              value={agentInstructions}
              onChange={(e) => {
                setAgentInstructions(e.target.value);
                if (formError) setFormError(null);
              }}
            />
            {formError && (
              <div
                data-testid="local-subagent-error"
                role="alert"
                style={{ fontSize: 12, color: 'var(--danger-soft)' }}
              >
                {formError}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                data-testid="local-subagent-cancel"
                className="qv-btn"
                onClick={resetForm}
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                data-testid="local-subagent-save"
                className="qv-btn qv-btn-primary"
                disabled={savingAgent}
              >
                <Save size={13} />
                <span>{editingFile ? t('subagents.localUpdate') : t('subagents.localSave')}</span>
              </button>
            </div>
          </form>
        )}

        {activeCwd && profiles && profiles.length === 0 && !showForm && (
          <div data-testid="local-subagents-empty" style={{ ...lastRowStyle, fontSize: 12.5, color: 'var(--text-muted)' }}>
            {t('subagents.localEmpty')}
          </div>
        )}
        {profiles?.map((p, i) => (
          <div
            key={p.file}
            data-testid="local-subagent-row"
            style={{
              ...(i === profiles.length - 1 ? lastRowStyle : rowStyle),
              gap: 12,
            }}
            title={p.file}
          >
            <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 500,
                    color: 'var(--text-primary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={p.name}
                >
                  {p.name}
                </span>
                <span style={{ fontSize: 11, color: 'var(--text-faint)', flexShrink: 0 }}>{p.origin}</span>
              </div>
              {(p.description || p.model) && (
                <span
                  style={{
                    fontSize: 12,
                    color: 'var(--text-muted)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={[p.description, p.model].filter(Boolean).join(' · ')}
                >
                  {[p.description, p.model].filter(Boolean).join(' · ')}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                data-testid={`local-subagent-edit-${p.name}`}
                className="qv-btn"
                style={{ height: 28 }}
                aria-label={t('subagents.localEdit', { name: p.name })}
                title={t('subagents.localEdit', { name: p.name })}
                onClick={() => handleStartEdit(p)}
              >
                <Pencil size={13} />
              </button>
              <button
                type="button"
                data-testid={`local-subagent-delete-${p.name}`}
                className="qv-btn"
                style={{ height: 28, color: 'var(--danger-soft)' }}
                aria-label={t('subagents.localDelete', { name: p.name })}
                title={t('subagents.localDelete', { name: p.name })}
                onClick={() => void handleDeleteAgent(p)}
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-faint)', lineHeight: 1.5 }}>{t('subagents.localDelegationNote')}</div>
    </div>
  );
};
