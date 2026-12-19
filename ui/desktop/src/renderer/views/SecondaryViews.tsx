import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import qoduck2 from '../../../resources/branding/Qoduck02-D2T2IjPH.webp';
import type { SkillDescriptor } from '../../shared/knowledge';
import { McpConnectorsPanel } from '../components/McpConnectorsPanel';
import { HooksOverview, useHooksCounter } from '../components/HooksPanels';
import { Toggle } from '../components/Toggle';
import { EmptyState } from '../components/ui/EmptyState';
import { LoadingState } from '../components/ui/LoadingState';
import { ErrorState } from '../components/ui/ErrorState';
import { onTabListKeyDown } from '../components/ui/tabList';
import { PluginsPanel } from '../components/PluginsPanel';
import { AgentsPanel } from '../components/AgentsPanel';
import { startCreatePluginTask, usePluginsSnapshot } from '../hooks/usePlugins';
import type { PluginsSnapshot } from '../../shared/plugins';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';

export const MyAttentionView: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useAppStore((s) => s.navigate);
  const pushToast = useAppStore((s) => s.pushToast);
  const tasks = useSessionStore((s) => s.tasks);
  const pendingApprovals = useSessionStore((s) => s.pendingApprovals);
  const setActiveTaskId = useSessionStore((s) => s.setActiveTaskId);
  const refreshSessions = useSessionStore((s) => s.initFromMain);

  const [tab, setTab] = useState<'now' | 'history'>('now');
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
  const statusLabel = (status: string): string => {
    if (status === 'waiting') return t('s28.attention.statusWaiting');
    if (status === 'running') return t('s28.attention.statusRunning');
    if (status === 'error') return t('s28.attention.statusError');
    return t('s28.attention.statusIdle');
  };

  return (
    <div className="attention-view" data-testid="attention-view">
      <div className="attention-inner">
        <div className="attention-header">
          <div className="attention-heading">
            <h1 className="attention-title">{t('s28.attention.title', { count: attentionTasks.length })}</h1>
            <div className="attention-subtitle">{t('views.myAttentionHandled', { count: historyTasks.length })}</div>
          </div>
          <div className="attention-toolbar">
            <input
              className="qv-input attention-search-input"
              data-testid="attention-search"
              aria-label={t('s28.attention.searchLabel')}
              placeholder={t('s28.attention.searchPlaceholder')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              type="button"
              className="titlebar-icon-btn"
              data-testid="attention-filter"
              aria-label={t('s28.attention.filterLabel')}
              title={t('s28.attention.filterLabel')}
              onClick={() => navigate('settings', { settingsTab: 'myAttention' })}
            >
              <SlidersHorizontal size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="titlebar-icon-btn"
              data-testid="attention-refresh"
              aria-label={t('s28.attention.refreshLabel')}
              title={t('s28.attention.refreshLabel')}
              onClick={() => {
                void refreshSessions();
                pushToast(t('s28.attention.refreshed'), 'info');
              }}
            >
              <RefreshCw size={15} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="attention-tabs" role="tablist" aria-label={t('s28.attention.filterLabel')} onKeyDown={onTabListKeyDown}>
          {(['now', 'history'] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              id={`attention-tab-${k}`}
              aria-controls="attention-panel"
              tabIndex={tab === k ? 0 : -1}
              className="attention-tab"
              data-testid={k === 'now' ? 'attention-tab-now' : 'attention-tab-history'}
              aria-selected={tab === k}
              aria-pressed={tab === k}
              data-active={tab === k ? 'true' : undefined}
              onClick={() => setTab(k)}
            >
              {t(k === 'now' ? 'views.tabNow' : 'views.tabHistory')} (
              {k === 'now' ? attentionTasks.length : historyTasks.length})
            </button>
          ))}
        </div>

        <div role="tabpanel" id="attention-panel" aria-labelledby={`attention-tab-${tab}`} className="attention-panel">
        {shownList.length === 0 ? (
          <EmptyState
            icon={<img src={qoduck2} alt={t('s28.attention.emptyAlt')} className="attention-empty-duck" />}
            title={t('views.myAttentionEmpty')}
            description={t('views.myAttentionPresent')}
            testId="attention-empty"
          />
        ) : (
          <div className="attention-list">
            {shownList.map((item) => {
              const approval = pendingApprovals[item.id];
              return (
                <div key={item.id} className="attention-item" data-testid="attention-item" data-task-id={item.id}>
                  <div className="attention-item-main">
                    <div className="attention-item-title-row">
                      <span className="attention-item-title">{item.title}</span>
                      {approval ? (
                        <span className="qv-badge-beta">
                          {t('s28.attention.approvalBadge', { tool: approval.toolName })}
                        </span>
                      ) : item.unread ? (
                        <span className="qv-badge-beta">{t('s28.attention.unreadBadge')}</span>
                      ) : null}
                      <span className="attention-status" data-status={item.status}>{statusLabel(item.status)}</span>
                    </div>
                    <div className="attention-item-meta">
                      {approval?.summary || item.cwd || new Date(item.updatedAt).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="qv-btn qv-btn-accent attention-open-btn"
                    data-testid="attention-open"
                    onClick={() => {
                      setActiveTaskId(item.id);
                      navigate('chat', { taskId: item.id });
                    }}
                  >
                    {t('s28.attention.open')}
                  </button>
                </div>
              );
            })}
          </div>
        )}
        </div>
      </div>
    </div>
  );
};

export const ExtensionsView: React.FC = () => {
  const plugins = usePluginsSnapshot();
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const tab = useAppStore((s) => s.extensionsTab);
  const setTab = useAppStore((s) => s.setExtensionsTab);
  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const activeCwd = workspaces.find((w) => w.id === activeWorkspaceId)?.path;

  const [pluginsOverride, setPluginsOverride] = useState<PluginsSnapshot | null>(null);
  const pluginsSnapshot = pluginsOverride ?? plugins.snapshot;
  useEffect(() => {
    setPluginsOverride(null);
  }, [plugins.snapshot]);
  const reloadPlugins = plugins.reload;
  useEffect(() => {
    if (tab === 'plugins') void reloadPlugins();
  }, [tab, reloadPlugins]);
  const [query, setQuery] = useState('');
  const [packFilter, setPackFilter] = useState<string>('all');
  const [realSkills, setRealSkills] = useState<SkillDescriptor[]>([]);
  const [selectedSkill, setSelectedSkill] = useState<SkillDescriptor | null>(null);
  const [showSkillForm, setShowSkillForm] = useState(false);
  const [showConnectorForm, setShowConnectorForm] = useState(false);
  const hooksCounter = useHooksCounter(activeCwd);
  const navigate = useAppStore((s) => s.navigate);
  const [skillName, setSkillName] = useState('');
  const [skillDesc, setSkillDesc] = useState('');
  const [skillBody, setSkillBody] = useState('');
  const [skillsLoading, setSkillsLoading] = useState(true);

  const reloadSkills = useCallback(async () => {
    if (!window.qoder?.knowledge) {
      setSkillsLoading(false);
      return;
    }
    setSkillsLoading(true);
    try {
      setRealSkills(await window.qoder.knowledge.listSkills(activeCwd));
    } finally {
      setSkillsLoading(false);
    }
  }, [activeCwd]);

  useEffect(() => {
    void reloadSkills();
  }, [reloadSkills]);

  useEffect(() => {
    if (tab === 'skills') {
      void reloadSkills();
    }
  }, [tab, reloadSkills]);

  const packs = ['all', ...Array.from(new Set(realSkills.map((s) => s.pack)))];
  const filteredSkills = realSkills.filter((sk) => {
    if (packFilter !== 'all' && sk.pack !== packFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return `${sk.name} ${sk.slug} ${sk.pack} ${sk.description}`.toLowerCase().includes(q);
  });

  const enabledCount = realSkills.filter((s) => s.enabled).length;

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
    pushToast(t('s28.extensions.skillSaved'), 'success');
    await reloadSkills();
  };

  const handleImportFolder = async () => {
    if (!window.qoder?.knowledge?.importSkillsFolder) return;
    const res = await window.qoder.knowledge.importSkillsFolder(undefined, activeCwd);
    setRealSkills(res.skills);
    if (res.imported > 0) {
      pushToast(t('s28.extensions.skillsImported', { count: res.imported }), 'success');
    }
  };

  return (
    <div className="extensions-view" data-testid="extensions-view">
      <div className="s28-page-head">
        <div>
          <h1 className="s28-settings-h1">{t('s28.extensions.title')}</h1>
          <p className="s28-page-subtitle">{t('s28.extensions.subtitle')}</p>
        </div>
      </div>

      <div className="extensions-header-row">
        <div className="extensions-tabs" role="tablist" aria-label={t('s28.extensions.title')} onKeyDown={onTabListKeyDown}>
          {(['connectors', 'skills', 'agents', 'plugins', 'hooks'] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              id={`extensions-tab-${k}`}
              aria-controls={`extensions-panel-${k}`}
              tabIndex={tab === k ? 0 : -1}
              className="extensions-tab"
              data-testid={`extensions-tab-${k}`}
              aria-selected={tab === k}
              aria-pressed={tab === k}
              data-active={tab === k ? 'true' : 'false'}
              onClick={() => setTab(k)}
            >
              {k === 'connectors'
                ? t('views.extensionsConnectors')
                : k === 'skills'
                  ? t('views.extensionsSkills')
                  : k === 'agents'
                    ? t('homeAgents.tab')
                    : k === 'plugins'
                      ? `${t('tools.pluginsSection')}${pluginsSnapshot ? ` ${pluginsSnapshot.plugins.length}` : ''}`
                      : t('hooks.tab')}
            </button>
          ))}
        </div>

        <div className="extensions-toolbar">
          {tab === 'skills' && (
            <>
              <input
                data-testid="skills-search-input"
                className="qv-input extensions-search-input"
                aria-label={t('views.extensionsSearch')}
                placeholder={t('views.extensionsSearch')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <span className="qv-btn s28-btn-sm">
                {enabledCount} / {realSkills.length}
              </span>
              <button
                type="button"
                data-testid="skills-import-btn"
                className="qv-btn s28-btn-sm"
                onClick={() => void handleImportFolder()}
              >
                {t('s28.extensions.importFolder')}
              </button>
              <button
                type="button"
                data-testid="skills-open-dir-btn"
                className="qv-btn s28-btn-sm"
                onClick={() => void window.qoder.knowledge.openSkillsDir()}
              >
                {t('s28.extensions.openFolder')}
              </button>
            </>
          )}
          {tab === 'hooks' && (
            <>
              <span className="qv-btn s28-btn-sm" data-testid="hooks-counter">
                {hooksCounter}
              </span>
              <button
                type="button"
                data-testid="hooks-open-settings"
                className="qv-btn qv-btn-accent s28-btn-sm"
                onClick={() => navigate('settings', { settingsTab: 'hooks' })}
              >
                {t('hooks.openSettings')}
              </button>
            </>
          )}
          {tab === 'plugins' && (
            <>
              <span className="qv-btn s28-btn-sm" data-testid="plugins-counter">
                {pluginsSnapshot ? `${pluginsSnapshot.plugins.filter((p) => p.enabled).length} / ${pluginsSnapshot.plugins.length}` : '…'}
              </span>
              <button type="button" className="qv-btn s28-btn-sm" data-testid="plugins-refresh" onClick={() => void plugins.reload()}>
                {t('tools.refresh')}
              </button>
              <button type="button" className="qv-btn s28-btn-sm" data-testid="plugins-open-dir" onClick={() => void window.qoder.plugins.openDir()}>
                {t('s28.extensions.openFolder')}
              </button>
              <button
                type="button"
                className="qv-btn qv-btn-accent s28-btn-sm"
                data-testid="plugins-create-btn"
                onClick={() => void startCreatePluginTask().catch((err) => pushToast(String(err), 'error'))}
              >
                {t('tools.createPlugin')}
              </button>
            </>
          )}
          {tab !== 'hooks' && tab !== 'plugins' && tab !== 'agents' && (
          <button
            type="button"
            data-testid={tab === 'skills' ? 'skills-create-btn' : 'connectors-add-btn'}
            className="qv-btn qv-btn-accent s28-btn-sm"
            onClick={() => {
              if (tab === 'skills') {
                setShowSkillForm((v) => !v);
              } else {
                setShowConnectorForm((v) => !v);
              }
            }}
          >
            {tab === 'skills' ? t('views.addSkills') : t('views.addConnectors')}
          </button>
          )}
        </div>
      </div>

      <div style={{ maxWidth: 1020, width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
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
            <div className="s28-section-title">{t('s28.extensions.createSkill')}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="qv-input"
                style={{ flex: 1 }}
                aria-label={t('s28.extensions.skillNamePlaceholder')}
                placeholder={t('s28.extensions.skillNamePlaceholder')}
                value={skillName}
                onChange={(e) => setSkillName(e.target.value)}
              />
              <input
                className="qv-input"
                style={{ flex: 2 }}
                aria-label={t('s28.extensions.skillDescPlaceholder')}
                placeholder={t('s28.extensions.skillDescPlaceholder')}
                value={skillDesc}
                onChange={(e) => setSkillDesc(e.target.value)}
              />
            </div>
            <textarea
              className="qv-textarea"
              rows={4}
              aria-label={t('s28.extensions.skillBodyPlaceholder')}
              placeholder={t('s28.extensions.skillBodyPlaceholder')}
              value={skillBody}
              onChange={(e) => setSkillBody(e.target.value)}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="qv-btn s28-btn-sm" onClick={() => setShowSkillForm(false)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="qv-btn qv-btn-primary s28-btn-sm">
                {t('s28.extensions.saveSkill')}
              </button>
            </div>
          </form>
        )}

        <div className="extensions-banner">
          <div className="extensions-banner-title">
            <Sparkles size={17} style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <span>{t('views.extensionsBannerTitle')}</span>
          </div>
          <div className="extensions-banner-sub">{t('views.extensionsBannerSub')}</div>
        </div>

        <div role="tabpanel" id={`extensions-panel-${tab}`} aria-labelledby={`extensions-tab-${tab}`} className="extensions-panel">
        {tab === 'agents' ? (
          <AgentsPanel activeCwd={activeCwd} />
        ) : tab === 'plugins' ? (
          !pluginsSnapshot && !plugins.error ? (
            <LoadingState label={t('s28.extensions.loadingPlugins')} skeletonLines={3} testId="plugins-loading" />
          ) : plugins.error && !pluginsSnapshot ? (
            <ErrorState variant="load" detail={plugins.error} onRetry={() => void plugins.reload()} testId="plugins-error" />
          ) : (
            <PluginsPanel snapshot={pluginsSnapshot} error={plugins.error} onChanged={setPluginsOverride} />
          )
        ) : tab === 'hooks' ? (
          <HooksOverview activeCwd={activeCwd} />
        ) : tab === 'connectors' ? (
          <McpConnectorsPanel
            activeCwd={activeCwd}
            showAdd={showConnectorForm}
            onToggleAdd={setShowConnectorForm}
            showHeaderBar={false}
          />
        ) : (
          <>
            <div className="extensions-packs" role="group" aria-label={t('views.extensionsSearch')}>
              {packs.map((pk) => (
                <button
                  key={pk}
                  type="button"
                  data-testid={`skills-pack-${pk}`}
                  className={packFilter === pk ? 'qv-btn qv-btn-accent s28-btn-sm' : 'qv-btn s28-btn-sm'}
                  aria-pressed={packFilter === pk}
                  onClick={() => setPackFilter(pk)}
                >
                  {pk}
                </button>
              ))}
            </div>

            {selectedSkill && (
              <div className="extensions-skill-preview" data-testid="skill-preview-card">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <span className="extensions-skill-title">{selectedSkill.name}</span>{' '}
                    <span className="qv-badge-beta">{selectedSkill.pack}</span>
                  </div>
                  <button type="button" className="qv-btn s28-btn-sm" onClick={() => setSelectedSkill(null)}>
                    {t('common.close')}
                  </button>
                </div>
                <div className="extensions-skill-path">{selectedSkill.skillMdPath}</div>
                <pre className="extensions-skill-body">{selectedSkill.body}</pre>
              </div>
            )}

            {skillsLoading ? (
              <LoadingState label={t('s28.extensions.loadingSkills')} skeletonLines={3} testId="skills-loading" />
            ) : filteredSkills.length === 0 ? (
              <EmptyState
                icon={<Sparkles size={20} />}
                title={query.trim() ? t('s28.extensions.noSkillsMatchTitle') : t('s28.extensions.noSkillsTitle')}
                description={query.trim() ? t('s28.extensions.noSkillsMatchHint') : t('s28.extensions.noSkillsHint')}
                action={
                  !query.trim() ? (
                    <button type="button" className="qv-btn qv-btn-accent s28-btn-sm" onClick={() => setShowSkillForm(true)}>
                      {t('s28.extensions.skillsEmptyCta')}
                    </button>
                  ) : undefined
                }
                testId="skills-empty"
              />
            ) : (
              <div className="extensions-skill-grid">
                {filteredSkills.map((sk) => (
                  <div
                    key={`${sk.source}:${sk.slug}`}
                    data-testid={`skill-card-${sk.slug}`}
                    className="extensions-skill-card"
                    data-enabled={sk.enabled ? 'true' : 'false'}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <button
                          type="button"
                          className="extensions-skill-title"
                          onClick={() => setSelectedSkill(sk)}
                        >
                          {sk.name}
                        </button>
                        <Toggle
                          checked={sk.enabled}
                          onChange={async (v) => {
                            const updated = await window.qoder.knowledge.setSkillEnabled(sk.slug, v, activeCwd);
                            setRealSkills(updated);
                          }}
                        />
                      </div>
                      <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                        <span className="qv-badge-beta">{sk.pack}</span>
                        <span className="extensions-skill-source">{sk.source}</span>
                      </div>
                      <div className="extensions-skill-desc">{sk.description}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
        </div>
      </div>
    </div>
  );
};
