import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2, Save, Search, Brain, BookText, Bot, Cpu, Pencil } from 'lucide-react';
import type { EngineStatusDto } from '../../shared/ipc';
import type { AgentProfile, MemoryEntry, MemoryScope, RuleDoc } from '../../shared/knowledge';
import type { AgentEngineType, AppSettings } from '../../shared/settings';
import { Toggle } from '../components/Toggle';
import { useAppStore } from '../store/appStore';
import { useSettingsStore } from '../store/settingsStore';
import { cardStyle, lastRowStyle, rowStyle, SettingRow } from './SettingsPrimitives';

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

  const [rulesDocs, setRulesDocs] = useState<RuleDoc[]>([]);
  const [globalRulesDraft, setGlobalRulesDraft] = useState('');
  const [savingRules, setSavingRules] = useState(false);

  const reloadKnowledge = useCallback(async () => {
    if (!window.qoder?.knowledge) return;
    const [mems, docs] = await Promise.all([
      searchQuery.trim()
        ? window.qoder.knowledge.searchMemories(searchQuery.trim(), activeCwd)
        : window.qoder.knowledge.listMemories(scopeFilter === 'all' ? undefined : scopeFilter, activeCwd),
      window.qoder.knowledge.loadRules(activeCwd),
    ]);
    setMemories(
      scopeFilter === 'all' ? mems : mems.filter((m) => m.scope === scopeFilter),
    );
    setRulesDocs(docs);
    const gDoc = docs.find((d) => d.source === 'global');
    setGlobalRulesDraft(gDoc?.content ?? '');
  }, [activeCwd, scopeFilter, searchQuery]);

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
      cwd: activeCwd,
    });
    setEditingSlug(undefined);
    setNewTitle('');
    setNewSummary('');
    setNewContent('');
    setShowNewForm(false);
    pushToast('Memory entry saved', 'success');
    await reloadKnowledge();
  };

  const handleStartEditMemory = (m: MemoryEntry) => {
    setEditingSlug(m.slug);
    setNewScope(m.scope);
    setNewTitle(m.title);
    setNewCategory(m.category);
    setNewSummary(m.summary);
    setNewContent(m.content);
    setShowNewForm(true);
  };

  const handleDeleteMemory = async (m: MemoryEntry) => {
    if (!window.qoder?.knowledge) return;
    await window.qoder.knowledge.deleteMemory(m.slug, m.scope, activeCwd);
    pushToast(`Deleted memory "${m.slug}"`, 'info');
    await reloadKnowledge();
  };

  const handleSaveGlobalRules = async () => {
    if (!window.qoder?.knowledge) return;
    setSavingRules(true);
    try {
      await window.qoder.knowledge.saveGlobalRules(globalRulesDraft);
      pushToast('Saved global AGENTS.md rules', 'success');
      await reloadKnowledge();
    } finally {
      setSavingRules(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.memory')}</h1>

      <div style={cardStyle}>
        <div style={rowStyle}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 500 }}>Global memory</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
              Remember preferences and facts across projects (Goose Memory extension)
            </div>
          </div>
          <Toggle checked={settings.autoMemoryEnabled} onChange={(v) => void update({ autoMemoryEnabled: v })} />
        </div>
        <div style={rowStyle}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 500 }}>Project memory</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
              Store repository-specific memory per workspace
            </div>
          </div>
          <Toggle
            checked={settings.autoMemoryUserScopeEnabled}
            onChange={(v) => void update({ autoMemoryUserScopeEnabled: v })}
          />
        </div>
        <div style={lastRowStyle}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 500 }}>Local memory backups</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
              Keep local snapshot backups instead of cloud sync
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
            <span style={{ fontSize: 14, fontWeight: 600 }}>Stored Memories ({memories.length})</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {(['all', 'global', 'project'] as const).map((sc) => (
              <button
                key={sc}
                type="button"
                data-testid={`memory-scope-${sc}`}
                className="qv-btn"
                style={{
                  height: 28,
                  padding: '0 10px',
                  background: scopeFilter === sc ? 'var(--bg-active)' : undefined,
                  color: scopeFilter === sc ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
                onClick={() => setScopeFilter(sc)}
              >
                {sc === 'all' ? 'All' : sc === 'global' ? 'Global' : 'Project'}
              </button>
            ))}
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search size={13} style={{ position: 'absolute', left: 9, color: 'var(--text-muted)' }} />
              <input
                data-testid="memory-search-input"
                className="qv-input"
                style={{ height: 28, width: 170, paddingLeft: 28 }}
                placeholder="Search memories..."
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
                setShowNewForm((v) => !v);
              }}
            >
              <Plus size={13} />
              <span>New memory</span>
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
              <select
                data-testid="memory-form-scope"
                className="qv-select"
                style={{ width: 120 }}
                value={newScope}
                disabled={Boolean(editingSlug)}
                onChange={(e) => setNewScope(e.target.value as MemoryScope)}
              >
                <option value="global">Global</option>
                <option value="project">Project</option>
              </select>
              <input
                data-testid="memory-form-title"
                className="qv-input"
                style={{ flex: 1 }}
                placeholder="Memory title / slug (e.g. coding-conventions)"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
              />
              <select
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
              </select>
            </div>
            <input
              data-testid="memory-form-summary"
              className="qv-input"
              placeholder="One-line summary"
              value={newSummary}
              onChange={(e) => setNewSummary(e.target.value)}
            />
            <textarea
              data-testid="memory-form-content"
              className="qv-textarea"
              rows={3}
              placeholder="Memory text..."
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
                Cancel
              </button>
              <button type="submit" data-testid="memory-form-save" className="qv-btn qv-btn-primary">
                <Save size={13} />
                <span>{editingSlug ? 'Update memory' : 'Save memory'}</span>
              </button>
            </div>
          </form>
        )}

        {memories.length === 0 ? (
          <div style={{ padding: '16px 18px', fontSize: 12.5, color: 'var(--text-faint)' }}>
            No memories found for this scope yet.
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
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 13.5, fontWeight: 500 }}>{m.title}</span>
                    <span className="qv-badge-beta">{m.scope}</span>
                    <span style={{ fontSize: 11, color: 'var(--text-faint)' }}>{m.category}</span>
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
                    aria-label={`Edit ${m.slug}`}
                    onClick={() => handleStartEditMemory(m)}
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    type="button"
                    data-testid={`memory-delete-${m.slug}`}
                    className="qv-btn"
                    style={{ height: 28, color: 'var(--danger-soft)' }}
                    aria-label={`Delete ${m.slug}`}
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
              <div style={{ fontSize: 14, fontWeight: 600 }}>Agent Rules (AGENTS.md)</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Injected into every Goose session from Skein global rules and active workspace AGENTS.md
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
            <span>{savingRules ? 'Saving...' : 'Save AGENTS.md'}</span>
          </button>
        </div>

        <div style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <textarea
            data-testid="rules-global-textarea"
            className="qv-textarea"
            rows={5}
            style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, lineHeight: 1.5 }}
            placeholder="# Global Skein rules (AGENTS.md)..."
            value={globalRulesDraft}
            onChange={(e) => setGlobalRulesDraft(e.target.value)}
          />
          {rulesDocs
            .filter((d) => d.source === 'project')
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
                  Active Workspace Rules: {d.path}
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

export const AgentsSettingsPanel: React.FC<{
  settings?: AppSettings;
  update?: (patch: Record<string, unknown>) => Promise<unknown>;
}> = ({ settings: propSettings, update: propUpdate }) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const storeSettings = useSettingsStore((s) => s.settings);
  const storeUpdate = useSettingsStore((s) => s.update);
  const settings = propSettings ?? storeSettings;
  const update = propUpdate ?? storeUpdate;

  const [engineStatus, setEngineStatus] = useState<EngineStatusDto | null>(null);
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');

  const loadEngineStatus = useCallback(async () => {
    if (!window.qoder?.engine?.getStatus) return;
    try {
      setEngineStatus(await window.qoder.engine.getStatus());
    } catch {
      // Ignore outside Electron IPC
    }
  }, []);

  const loadAgents = useCallback(async () => {
    if (!window.qoder?.knowledge) return;
    setAgents(await window.qoder.knowledge.listAgents());
  }, []);

  useEffect(() => {
    void loadAgents();
    void loadEngineStatus();
  }, [loadAgents, loadEngineStatus]);

  const selectedEngine: AgentEngineType = settings.agent?.engine ?? 'goose';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !systemPrompt.trim() || !window.qoder?.knowledge) return;
    await window.qoder.knowledge.saveAgent({
      name: name.trim(),
      description: description.trim() || 'Custom subagent profile',
      skills: skillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      mcpServers: [],
      systemPrompt: systemPrompt.trim(),
    });
    setName('');
    setDescription('');
    setSkillsText('');
    setSystemPrompt('');
    setShowCreate(false);
    pushToast('Agent profile saved to ~/.qoder-vibe/agents', 'success');
    await loadAgents();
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
          <select
            className="qv-select"
            data-testid="agent-engine-select"
            value={selectedEngine}
            onChange={async (e) => {
              const nextEngine = e.target.value as AgentEngineType;
              await update({ agent: { engine: nextEngine } });
              await loadEngineStatus();
            }}
          >
            <option value="goose">{t('settings.agent.engineGoose')}</option>
            <option value="builtin">{t('settings.agent.engineBuiltin')}</option>
            <option value="opencode">{t('settings.agent.engineOpencode')}</option>
          </select>
        </SettingRow>
        <SettingRow
          title={t('settings.agent.runtimeTitle')}
          desc={
            selectedEngine === 'builtin'
              ? t('settings.agent.runtimeBuiltinDesc')
              : t('settings.agent.runtimeIsolatedDesc', {
                  path: engineStatus?.dataRoot ? `${engineStatus.dataRoot}\\${selectedEngine}` : `~/.qoder-vibe/engines/${selectedEngine}`,
                })
          }
          last
        >
          <span
            data-testid="agent-engine-status"
            style={{
              fontSize: 11.5,
              padding: '3px 8px',
              borderRadius: 6,
              background: 'var(--bg-app)',
              border: '1px solid var(--border-subtle)',
              color:
                selectedEngine === 'goose' && engineStatus && !engineStatus.gooseAvailable
                  ? 'var(--danger-soft)'
                  : selectedEngine === 'opencode' && engineStatus && !engineStatus.opencodeAvailable
                    ? 'var(--danger-soft)'
                    : 'var(--text-secondary)',
            }}
          >
            {selectedEngine === 'builtin'
              ? 'Built-in active'
              : selectedEngine === 'goose'
                ? engineStatus?.running && engineStatus.runningEngine === 'goose'
                  ? 'Goose ACP running'
                  : engineStatus?.gooseAvailable === false
                    ? 'goose.exe missing'
                    : 'Goose ACP ready'
                : engineStatus?.running && engineStatus.runningEngine === 'opencode'
                  ? 'opencode ACP running'
                  : engineStatus?.opencodeAvailable === false
                    ? 'opencode missing'
                    : 'opencode ACP ready'}
          </span>
        </SettingRow>
      </div>

      <div style={cardStyle}>
        <div style={rowStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Bot size={16} style={{ color: 'var(--accent)' }} />
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>Local Agent Profiles ({agents.length})</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                Markdown definitions stored in ~/.qoder-vibe/agents/*.md for RunSubagent
              </div>
            </div>
          </div>
          <button
            type="button"
            className="qv-btn qv-btn-primary"
            style={{ height: 30 }}
            onClick={() => setShowCreate((v) => !v)}
          >
            <Plus size={13} />
            <span>New agent</span>
          </button>
        </div>

        {showCreate && (
          <form
            onSubmit={(e) => void handleSave(e)}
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
              <input
                className="qv-input"
                style={{ flex: 1 }}
                placeholder="Agent name (e.g. Code Reviewer)"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <input
                className="qv-input"
                style={{ flex: 1 }}
                placeholder="Skills (comma-separated slugs, optional)"
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
              />
            </div>
            <input
              className="qv-input"
              placeholder="When should the orchestrator delegate to this agent?"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <textarea
              className="qv-textarea"
              rows={4}
              placeholder="Subagent system prompt..."
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="qv-btn" onClick={() => setShowCreate(false)}>
                Cancel
              </button>
              <button type="submit" className="qv-btn qv-btn-primary">
                <Save size={13} />
                <span>Save agent</span>
              </button>
            </div>
          </form>
        )}

        {agents.length === 0 ? (
          <div style={{ padding: '16px 18px', fontSize: 12.5, color: 'var(--text-faint)' }}>
            No custom agent markdown profiles yet. Click &ldquo;New agent&rdquo; or drop a .md file into ~/.qoder-vibe/agents/.
          </div>
        ) : (
          <div>
            {agents.map((ag, idx) => (
              <div
                key={ag.slug}
                style={{
                  padding: '13px 18px',
                  borderBottom: idx === agents.length - 1 ? 'none' : '1px solid var(--border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 13.5, fontWeight: 500 }}>{ag.name}</span>
                    <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--text-faint)' }}>
                      {ag.slug}.md
                    </span>
                    {ag.skills.map((sk) => (
                      <span key={sk} className="qv-badge-beta">
                        {sk}
                      </span>
                    ))}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{ag.description}</div>
                </div>
                <button
                  type="button"
                  className="qv-btn"
                  style={{ height: 28, color: 'var(--danger-soft)' }}
                  aria-label={`Delete agent ${ag.slug}`}
                  onClick={async () => {
                    await window.qoder.knowledge.deleteAgent(ag.slug);
                    await loadAgents();
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
