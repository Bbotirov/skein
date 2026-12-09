import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Search,
  RefreshCw,
  SlidersHorizontal,
  GitFork,
  BookOpen,
  AppWindow,
  Plus,
  Check,
  Sparkles,
} from 'lucide-react';
import qoduck2 from '../../../resources/branding/Qoduck02-D2T2IjPH.webp';
import type { SkillDescriptor } from '../../shared/knowledge';
import { McpConnectorsPanel } from '../components/McpConnectorsPanel';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';

export { QBotView } from './QBotView';

export const MyAttentionView: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useAppStore((s) => s.navigate);
  const pushToast = useAppStore((s) => s.pushToast);
  const tasks = useSessionStore((s) => s.tasks);
  const pendingApprovals = useSessionStore((s) => s.pendingApprovals);
  const setActiveTaskId = useSessionStore((s) => s.setActiveTaskId);
  const refreshSessions = useSessionStore((s) => s.initFromMain);

  const [tab, setTab] = useState<'now' | 'history'>('now');
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();
  const attentionTasks = tasks.filter((item) => {
    if (item.archived) return false;
    const needsAttention = Boolean(pendingApprovals[item.id]) || item.unread || item.status === 'waiting';
    if (!needsAttention) return false;
    return !q || item.title.toLowerCase().includes(q);
  });
  const historyTasks = tasks.filter(
    (item) => !item.archived && (!q || item.title.toLowerCase().includes(q)),
  );
  const shownList = tab === 'now' ? attentionTasks : historyTasks;

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: '14px 28px', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}>
        {searchOpen && (
          <input
            className="qv-input"
            style={{ width: 220, height: 28 }}
            placeholder="Filter attention items..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        <button
          type="button"
          className="titlebar-icon-btn"
          aria-label="Search"
          onClick={() => setSearchOpen((v) => !v)}
        >
          <Search size={15} />
        </button>
        <button
          type="button"
          className="titlebar-icon-btn"
          aria-label="Filter"
          onClick={() => navigate('settings', { settingsTab: 'myAttention' })}
        >
          <SlidersHorizontal size={15} />
        </button>
        <button
          type="button"
          className="titlebar-icon-btn"
          aria-label="Refresh"
          onClick={() => {
            void refreshSessions();
            pushToast('Attention queue refreshed', 'info');
          }}
        >
          <RefreshCw size={15} />
        </button>
      </div>

      <div style={{ maxWidth: 820, width: '100%', margin: '24px auto 0', display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 500 }}>
            {attentionTasks.length === 0
              ? t('views.myAttentionEmpty')
              : `${attentionTasks.length} task(s) waiting for your attention`}
          </h1>
          <div style={{ fontSize: 16, color: 'var(--text-muted)', marginTop: 4 }}>
            {t('views.myAttentionHandled', { count: historyTasks.length })}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 16 }}>
          {(['now', 'history'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              style={{
                fontSize: 13.5,
                fontWeight: tab === k ? 600 : 400,
                color: tab === k ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              {t(k === 'now' ? 'views.tabNow' : 'views.tabHistory')} (
              {k === 'now' ? attentionTasks.length : historyTasks.length})
            </button>
          ))}
        </div>

        {shownList.length === 0 ? (
          <div style={{ minHeight: 280, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <img src={qoduck2} alt="Calm duck" style={{ width: 76, height: 76, opacity: 0.75 }} />
            <div style={{ fontSize: 14, fontWeight: 500 }}>{t('views.myAttentionEmpty')}</div>
            <div style={{ fontSize: 12, color: 'var(--text-faint)' }}>{t('views.myAttentionPresent')}</div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {shownList.map((item) => {
              const approval = pendingApprovals[item.id];
              return (
                <div
                  key={item.id}
                  style={{
                    padding: '12px 16px',
                    borderRadius: 12,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-raised)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 14, fontWeight: 600 }}>{item.title}</span>
                      {approval ? (
                        <span className="qv-badge-beta">Approval: {approval.toolName}</span>
                      ) : item.unread ? (
                        <span className="qv-badge-beta">Unread</span>
                      ) : (
                        <span style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>{item.status}</span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                      {approval?.summary || item.cwd || new Date(item.updatedAt).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="qv-btn qv-btn-accent"
                    style={{ height: 28 }}
                    onClick={() => {
                      setActiveTaskId(item.id);
                      navigate('chat', { taskId: item.id });
                    }}
                  >
                    Open
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export const ExtensionsView: React.FC = () => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const activeCwd = workspaces.find((w) => w.id === activeWorkspaceId)?.path;

  const [tab, setTab] = useState<'plugins' | 'skills' | 'connectors'>('plugins');
  const [query, setQuery] = useState('');
  const [installedIds, setInstalledIds] = useState<string[]>(['local-fs', 'local-git']);
  const [realSkills, setRealSkills] = useState<SkillDescriptor[]>([]);
  const [showSkillForm, setShowSkillForm] = useState(false);
  const [showConnectorForm, setShowConnectorForm] = useState(false);
  const [skillName, setSkillName] = useState('');
  const [skillDesc, setSkillDesc] = useState('');
  const [skillBody, setSkillBody] = useState('');

  const reloadSkills = useCallback(async () => {
    if (!window.qoder?.knowledge) return;
    setRealSkills(await window.qoder.knowledge.listSkills(activeCwd));
  }, [activeCwd]);

  useEffect(() => {
    void reloadSkills();
  }, [reloadSkills]);

  const localItems = [
    { id: 'local-fs', name: 'Workspace Files', desc: 'Read, write, edit, glob, and grep inside workspace directories.', cat: 'Plugins' },
    { id: 'local-git', name: 'Git Integration', desc: 'Local branch inspection, commit templates, and status checks.', cat: 'Plugins' },
    ...realSkills.map((sk) => ({
      id: `skill-${sk.slug}`,
      name: sk.name,
      desc: sk.description,
      cat: 'Skills',
    })),
    { id: 'mcp-agent-bus', name: 'agent-bus (stdio)', desc: 'Local MCP stdio connector configured via ~/.qoder-vibe/mcp.json (S7).', cat: 'Connectors' },
  ].filter(
    (item) =>
      (tab === 'plugins' ? item.cat === 'Plugins' : tab === 'skills' ? item.cat === 'Skills' : item.cat === 'Connectors') &&
      `${item.name} ${item.desc}`.toLowerCase().includes(query.toLowerCase()),
  );

  const handleCreateSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!skillName.trim() || !skillBody.trim() || !window.qoder?.knowledge) return;
    await window.qoder.knowledge.createSkill({
      name: skillName.trim(),
      description: skillDesc.trim() || skillName.trim(),
      body: skillBody.trim(),
    });
    setSkillName('');
    setSkillDesc('');
    setSkillBody('');
    setShowSkillForm(false);
    pushToast('Saved SKILL.md to ~/.qoder-vibe/skills', 'success');
    await reloadSkills();
  };

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: '14px 28px', overflowY: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
        <div style={{ display: 'flex', gap: 18 }}>
          {(['plugins', 'skills', 'connectors'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              style={{
                fontSize: 14,
                fontWeight: tab === k ? 600 : 400,
                color: tab === k ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              {t(`views.extensions${k.charAt(0).toUpperCase() + k.slice(1)}`)}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            className="qv-input"
            style={{ width: 220 }}
            placeholder={t('views.extensionsSearch')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="qv-btn" style={{ height: 32 }}>
            {t('views.installedCount', { count: installedIds.length + realSkills.length })}
          </span>
          <button
            type="button"
            className="qv-btn qv-btn-accent"
            style={{ height: 32 }}
            onClick={() => {
              if (tab === 'skills') {
                setShowSkillForm((v) => !v);
              } else if (tab === 'connectors') {
                setShowConnectorForm((v) => !v);
              } else {
                setTab('skills');
                setShowSkillForm(true);
              }
            }}
          >
            {tab === 'plugins' ? t('views.addPlugins') : tab === 'skills' ? t('views.addSkills') : t('views.addConnectors')}
          </button>
        </div>
      </div>

      <div style={{ maxWidth: 1020, width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
        {showSkillForm && tab === 'skills' && (
          <form
            onSubmit={(e) => void handleCreateSkill(e)}
            style={{
              padding: 16,
              borderRadius: 12,
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-raised)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 600 }}>Create SKILL.md (~/.qoder-vibe/skills)</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="qv-input"
                style={{ flex: 1 }}
                placeholder="Skill name (e.g. code-audit)"
                value={skillName}
                onChange={(e) => setSkillName(e.target.value)}
              />
              <input
                className="qv-input"
                style={{ flex: 2 }}
                placeholder="Description (when should the agent use this skill?)"
                value={skillDesc}
                onChange={(e) => setSkillDesc(e.target.value)}
              />
            </div>
            <textarea
              className="qv-textarea"
              rows={4}
              placeholder="Markdown instructions for SKILL.md body..."
              value={skillBody}
              onChange={(e) => setSkillBody(e.target.value)}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="qv-btn" onClick={() => setShowSkillForm(false)}>
                Cancel
              </button>
              <button type="submit" className="qv-btn qv-btn-primary">
                Save SKILL.md
              </button>
            </div>
          </form>
        )}
        <div
          style={{
            padding: '18px 20px',
            borderRadius: 12,
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-raised)',
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} style={{ color: 'var(--accent)' }} />
            <span>{t('views.extensionsBannerTitle')}</span>
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>{t('views.extensionsBannerSub')}</div>
        </div>

        {tab === 'connectors' ? (
          <McpConnectorsPanel
            activeCwd={activeCwd}
            showAdd={showConnectorForm}
            onToggleAdd={setShowConnectorForm}
            showHeaderBar={false}
          />
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
            {localItems.map((item) => {
              const installed = installedIds.includes(item.id);
              return (
                <div
                  key={item.id}
                  style={{
                    padding: 14,
                    borderRadius: 10,
                    background: 'var(--bg-raised)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>{item.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.desc}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="qv-btn"
                    style={{ width: 28, height: 28, padding: 0, flexShrink: 0 }}
                    onClick={() =>
                      setInstalledIds((prev) =>
                        prev.includes(item.id) ? prev.filter((x) => x !== item.id) : [...prev, item.id],
                      )
                    }
                  >
                    {installed ? <Check size={14} style={{ color: 'var(--ok)' }} /> : <Plus size={14} />}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export const RepoWikiView: React.FC = () => {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'all' | 'generated' | 'notGenerated'>('all');

  return (
    <div style={{ flex: 1, minHeight: 0, padding: '24px 36px', overflowY: 'auto' }}>
      <div style={{ maxWidth: 960, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('views.repoWikiBanner')}</h1>
          <p style={{ margin: '6px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>{t('views.repoWikiPromo')}</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          {(['all', 'generated', 'notGenerated'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className="qv-btn"
              style={{
                background: tab === k ? 'var(--bg-active)' : 'transparent',
                borderColor: tab === k ? 'var(--border-strong)' : 'transparent',
              }}
            >
              {k === 'all' ? t('views.filterAll') : k === 'generated' ? 'Generated' : 'Not generated'}
            </button>
          ))}
        </div>
        <div
          style={{
            minHeight: 240,
            borderRadius: 12,
            border: '1px dashed var(--border-default)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            textAlign: 'center',
            padding: 24,
          }}
        >
          <GitFork size={22} style={{ color: 'var(--text-muted)' }} />
          <div style={{ fontSize: 14, fontWeight: 600 }}>{t('views.noEligibleProjects')}</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{t('views.noEligibleProjectsHint')}</div>
        </div>
      </div>
    </div>
  );
};

export const KnowledgeBaseView: React.FC = () => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);

  return (
    <div style={{ flex: 1, minHeight: 0, padding: '24px 36px', overflowY: 'auto' }}>
      <div style={{ maxWidth: 960, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('views.knowledgeBanner')}</h1>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>{t('views.knowledgeSub')}</p>
        </div>
        <div
          style={{
            minHeight: 260,
            borderRadius: 12,
            border: '1px dashed var(--border-default)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            textAlign: 'center',
            padding: 24,
          }}
        >
          <BookOpen size={22} style={{ color: 'var(--text-muted)' }} />
          <div style={{ fontSize: 14, fontWeight: 600 }}>{t('views.noKnowledgeBases')}</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{t('views.noKnowledgeBasesHint')}</div>
          <button
            type="button"
            className="qv-btn qv-btn-accent"
            onClick={() => pushToast(t('views.localModeHiddenHint'))}
          >
            {t('views.createKnowledgeBase')}
          </button>
        </div>
      </div>
    </div>
  );
};

export const SitesView: React.FC = () => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);

  return (
    <div style={{ flex: 1, minHeight: 0, padding: '24px 36px', overflowY: 'auto' }}>
      <div style={{ maxWidth: 960, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('views.sitesBanner')}</h1>
          <p style={{ margin: '6px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>{t('views.localModeHiddenHint')}</p>
        </div>
        <div
          style={{
            minHeight: 260,
            borderRadius: 12,
            border: '1px dashed var(--border-default)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            textAlign: 'center',
            padding: 24,
          }}
        >
          <AppWindow size={22} style={{ color: 'var(--text-muted)' }} />
          <div style={{ fontSize: 14, fontWeight: 600 }}>{t('views.sitesEmptyTitle')}</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{t('views.sitesEmptySub')}</div>
          <button
            type="button"
            className="qv-btn qv-btn-accent"
            onClick={() => pushToast(t('views.localModeHiddenHint'))}
          >
            {t('views.createSite')}
          </button>
        </div>
      </div>
    </div>
  );
};
