import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Copy,
  Edit3,
  Folder,
  Laptop,
  ListChecks,
  MessageSquare,
  Play,
  Plus,
  Trash2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import qoduck1 from '../../../resources/branding/Qoduck01-Dwn546pz.webp';
import qoduck2 from '../../../resources/branding/Qoduck02-D2T2IjPH.webp';
import qoduck3 from '../../../resources/branding/Qoduck03-CaD-CBFW.webp';
import qoduck4 from '../../../resources/branding/Qoduck04-C0t6fpyv.webp';
import { EFFORT_LABELS, type ModelDescriptor } from '../../shared/models';
import {
  QBOT_AVATAR_IDS,
  QBOT_AVAILABLE_TOOLS,
  type QBotAvatarId,
  type QBotRecord,
} from '../../shared/qbot';
import type { ThinkingEffort } from '../../shared/settings';
import { useAppStore } from '../store/appStore';
import { useQBotStore } from '../store/qbotStore';
import { useSessionStore } from '../store/sessionStore';

export const QBOT_AVATAR_MAP: Record<QBotAvatarId, string> = {
  'qoduck-01': qoduck1,
  'qoduck-02': qoduck2,
  'qoduck-03': qoduck3,
  'qoduck-04': qoduck4,
};

const QBotEditorModal: React.FC = () => {
  const editorOpen = useQBotStore((s) => s.editorOpen);
  const editingQBot = useQBotStore((s) => s.editingQBot);
  const draftAvatar = useQBotStore((s) => s.draftAvatar);
  const closeEditor = useQBotStore((s) => s.closeEditor);
  const createQBot = useQBotStore((s) => s.createQBot);
  const updateQBot = useQBotStore((s) => s.updateQBot);

  const workspaces = useSessionStore((s) => s.workspaces);
  const selectedModelId = useSessionStore((s) => s.selectedModelId);
  const selectedEffort = useSessionStore((s) => s.selectedEffort);
  const pushToast = useAppStore((s) => s.pushToast);

  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<QBotAvatarId>('qoduck-02');
  const [description, setDescription] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [modelId, setModelId] = useState('');
  const [effort, setEffort] = useState<ThinkingEffort>('maximum');
  const [tools, setTools] = useState<string[]>(['Read', 'Grep']);
  const [workspace, setWorkspace] = useState('');
  const [models, setModels] = useState<ModelDescriptor[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!editorOpen) return;
    setErrorMsg('');
    if (editingQBot) {
      setName(editingQBot.name);
      setAvatar(editingQBot.avatar);
      setDescription(editingQBot.description);
      setSystemPrompt(editingQBot.systemPrompt);
      setModelId(editingQBot.modelId);
      setEffort(editingQBot.effort);
      setTools([...editingQBot.tools]);
      setWorkspace(editingQBot.workspace ?? '');
    } else {
      setName('');
      setAvatar(draftAvatar);
      setDescription('');
      setSystemPrompt('');
      setModelId(selectedModelId || 'local-deepseek-flash');
      setEffort(selectedEffort || 'maximum');
      setTools(['Read', 'Grep']);
      setWorkspace('');
    }
    if (window.qoder?.models?.list) {
      void window.qoder.models
        .list()
        .then((res) => setModels(res.models))
        .catch(() => undefined);
    }
  }, [editorOpen, editingQBot, draftAvatar, selectedModelId, selectedEffort]);

  if (!editorOpen) return null;

  const toggleTool = (toolName: string) => {
    setTools((prev) =>
      prev.includes(toolName) ? prev.filter((t) => t !== toolName) : [...prev, toolName],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg('Please enter a QBot name.');
      return;
    }
    if (!systemPrompt.trim()) {
      setErrorMsg('Please enter a system prompt for this QBot role.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      if (editingQBot) {
        await updateQBot(editingQBot.id, {
          name: name.trim(),
          avatar,
          description: description.trim(),
          systemPrompt: systemPrompt.trim(),
          modelId,
          effort,
          tools,
          workspace: workspace.trim(),
        });
        pushToast(`Updated QBot "${name.trim()}"`, 'success');
      } else {
        await createQBot({
          name: name.trim(),
          avatar,
          description: description.trim(),
          systemPrompt: systemPrompt.trim(),
          modelId,
          effort,
          tools,
          workspace: workspace.trim() || undefined,
        });
        pushToast(`Created QBot "${name.trim()}"`, 'success');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const modelOptions =
    models.some((m) => m.id === modelId) || !modelId
      ? models
      : [
          {
            id: modelId,
            name: modelId,
            providerId: 'custom',
            providerName: 'Configured',
            providerColor: '#73CD94',
            isDefault: false,
            rateLabel: 'BYOK',
            maxContextWindow: 200000,
            defaultContextWindow: 128000,
            supportsThinking: true,
            defaultThinking: true,
            defaultEffort: effort,
            capabilities: ['tools', 'streaming'] as const,
          },
          ...models,
        ];

  return (
    <div className="modal-backdrop" onClick={closeEditor}>
      <form
        data-testid="qbot-modal"
        className="modal-card"
        style={{ width: 600, maxWidth: '94vw', padding: 20, gap: 14, background: 'var(--bg-modal-outer)' }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => void handleSubmit(e)}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
            {editingQBot ? `Edit QBot · ${editingQBot.name}` : 'Create QBot'}
          </h2>
          <button type="button" className="titlebar-icon-btn" onClick={closeEditor} aria-label="Close QBot modal">
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            background: 'var(--bg-settings-card)',
            borderRadius: 10,
            padding: 14,
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              {QBOT_AVATAR_IDS.map((avId) => {
                const active = avatar === avId;
                return (
                  <button
                    key={avId}
                    type="button"
                    data-testid={`qbot-avatar-${avId}`}
                    onClick={() => setAvatar(avId)}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 9999,
                      background: 'var(--bg-app)',
                      border: active ? '2px solid var(--accent)' : '1px solid var(--border-default)',
                      display: 'grid',
                      placeItems: 'center',
                      opacity: active ? 1 : 0.72,
                    }}
                  >
                    <img src={QBOT_AVATAR_MAP[avId]} alt={avId} style={{ width: '78%', height: '78%', objectFit: 'contain' }} />
                  </button>
                );
              })}
            </div>
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 12, fontWeight: 500 }}>Name</label>
              <input
                autoFocus
                data-testid="qbot-input-name"
                className="qv-input"
                placeholder="e.g. Release Auditor"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label style={{ fontSize: 12, fontWeight: 500 }}>Description</label>
            <input
              data-testid="qbot-input-description"
              className="qv-input"
              placeholder="Short summary of this QBot's specialty..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label style={{ fontSize: 12, fontWeight: 500 }}>System prompt / Persona</label>
            <textarea
              data-testid="qbot-input-prompt"
              className="qv-textarea"
              rows={4}
              placeholder="You are a focused specialist assistant..."
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 12, fontWeight: 500 }}>Default Model</label>
              <select
                data-testid="qbot-select-model"
                className="qv-select"
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
              >
                {modelOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.providerName})
                  </option>
                ))}
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 12, fontWeight: 500 }}>Thinking Effort</label>
              <select
                data-testid="qbot-select-effort"
                className="qv-select"
                value={effort}
                onChange={(e) => setEffort(e.target.value as ThinkingEffort)}
              >
                {(['medium', 'high', 'maximum', 'extraHigh'] as const).map((eff) => (
                  <option key={eff} value={eff}>
                    {EFFORT_LABELS[eff]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 12, fontWeight: 500 }}>Preferred Tools</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {QBOT_AVAILABLE_TOOLS.map((toolName) => {
                const active = tools.includes(toolName);
                return (
                  <button
                    key={toolName}
                    type="button"
                    data-testid={`qbot-tool-${toolName}`}
                    onClick={() => toggleTool(toolName)}
                    className="qv-btn"
                    style={{
                      height: 26,
                      fontSize: 12,
                      padding: '0 10px',
                      background: active ? 'var(--bg-active)' : 'var(--bg-app)',
                      borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                      color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {toolName}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label style={{ fontSize: 12, fontWeight: 500 }}>Workspace (optional)</label>
            <select
              data-testid="qbot-select-workspace"
              className="qv-select"
              value={workspace}
              onChange={(e) => setWorkspace(e.target.value)}
            >
              <option value="">Use active workspace / none</option>
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.path}>
                  {ws.name} ({ws.path})
                </option>
              ))}
            </select>
          </div>

          {errorMsg && (
            <div style={{ fontSize: 12, color: 'var(--danger-soft)' }}>{errorMsg}</div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="qv-btn" onClick={closeEditor}>
            Cancel
          </button>
          <button
            type="submit"
            data-testid="qbot-submit-btn"
            className="qv-btn qv-btn-accent"
            disabled={saving}
          >
            {saving ? 'Saving...' : editingQBot ? 'Save changes' : 'Create QBot'}
          </button>
        </div>
      </form>
    </div>
  );
};

export const QBotView: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useAppStore((s) => s.navigate);
  const pushToast = useAppStore((s) => s.pushToast);

  const qbots = useQBotStore((s) => s.qbots);
  const selectedQBotId = useQBotStore((s) => s.selectedQBotId);
  const setSelectedQBotId = useQBotStore((s) => s.setSelectedQBotId);
  const loadQBots = useQBotStore((s) => s.loadQBots);
  const openCreateModal = useQBotStore((s) => s.openCreateModal);
  const openEditModal = useQBotStore((s) => s.openEditModal);
  const duplicateQBot = useQBotStore((s) => s.duplicateQBot);
  const deleteQBot = useQBotStore((s) => s.deleteQBot);

  const tasks = useSessionStore((s) => s.tasks);
  const workspaces = useSessionStore((s) => s.workspaces);
  const createTask = useSessionStore((s) => s.createTask);
  const setActiveTaskId = useSessionStore((s) => s.setActiveTaskId);

  const [onboardingIdx, setOnboardingIdx] = useState(1);
  const [confirmDeleteBot, setConfirmDeleteBot] = useState<QBotRecord | null>(null);

  useEffect(() => {
    void loadQBots();
  }, [loadQBots]);

  const activeBot = useMemo(
    () => qbots.find((b) => b.id === selectedQBotId) ?? qbots[0] ?? null,
    [qbots, selectedQBotId],
  );

  const botSessions = useMemo(() => {
    if (!activeBot) return [];
    return tasks.filter((item) => !item.archived && item.qbotId === activeBot.id);
  }, [tasks, activeBot]);

  const handleRunBot = async (bot: QBotRecord) => {
    const matchedWs = bot.workspace
      ? workspaces.find((w) => w.path === bot.workspace || w.id === bot.workspace) ?? null
      : null;

    const created = await createTask('', {
      skipSend: true,
      workspaceId: bot.workspace ? (matchedWs?.id ?? null) : undefined,
      cwd: bot.workspace || undefined,
      modelId: bot.modelId,
      effort: bot.effort,
      qbotId: bot.id,
      qbotName: bot.name,
      systemPrompt: bot.systemPrompt,
      allowedTools: bot.tools,
    });
    setSelectedQBotId(bot.id);
    navigate('chat', { taskId: created.id });
  };

  if (qbots.length === 0) {
    return (
      <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 24 }}>
        <div
          style={{
            position: 'relative',
            width: 440,
            borderRadius: 16,
            background: 'var(--bg-raised)',
            border: '1px solid var(--border-subtle)',
            padding: '28px 26px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          <button
            type="button"
            className="titlebar-icon-btn"
            aria-label="Close QBot intro"
            onClick={() => navigate('new-task')}
            style={{ position: 'absolute', top: 12, right: 12 }}
          >
            <X size={15} />
          </button>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
            {QBOT_AVATAR_IDS.map((avId, i) => {
              const active = onboardingIdx === i;
              return (
                <button
                  key={avId}
                  type="button"
                  onClick={() => setOnboardingIdx(i)}
                  style={{
                    width: active ? 76 : 54,
                    height: active ? 76 : 54,
                    borderRadius: 9999,
                    background: 'var(--bg-app)',
                    border: active ? '2px solid var(--accent)' : '1px solid var(--border-default)',
                    display: 'grid',
                    placeItems: 'center',
                    overflow: 'hidden',
                    transition: 'all 140ms ease',
                    opacity: active ? 1 : 0.72,
                  }}
                >
                  <img src={QBOT_AVATAR_MAP[avId]} alt={`QBot ${i + 1}`} style={{ width: '80%', height: '80%', objectFit: 'contain' }} />
                </button>
              );
            })}
          </div>

          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>{t('views.qbotOnboardingTitle')}</h2>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, textAlign: 'left', fontSize: 12.5, color: 'var(--text-secondary)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Zap size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              <span>{t('views.qbotBullet1')}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Laptop size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              <span>{t('views.qbotBullet2')}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <ListChecks size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              <span>{t('views.qbotBullet3')}</span>
            </div>
          </div>

          <button
            type="button"
            data-testid="qbot-create-first-btn"
            onClick={() => openCreateModal(QBOT_AVATAR_IDS[onboardingIdx])}
            style={{
              height: 36,
              borderRadius: 10,
              background: 'var(--text-primary)',
              color: 'var(--bg-app)',
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {t('views.createFirstQbot')}
          </button>
        </div>

        <QBotEditorModal />
      </div>
    );
  }

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '24px 36px' }}>
      <div style={{ maxWidth: 960, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>QBot Roles</h1>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
              Persistent role bots saved in ~/.qoder-vibe/qbots.json ({qbots.length})
            </p>
          </div>
          <button
            type="button"
            data-testid="qbot-new-btn"
            className="qv-btn qv-btn-accent"
            onClick={() => openCreateModal()}
          >
            <Plus size={14} /> New QBot
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
          {qbots.map((bot) => {
            const isSelected = activeBot?.id === bot.id;
            const sessionCount = tasks.filter((item) => !item.archived && item.qbotId === bot.id).length;

            return (
              <div
                key={bot.id}
                data-testid="qbot-card"
                onClick={() => setSelectedQBotId(bot.id)}
                style={{
                  padding: 16,
                  borderRadius: 12,
                  border: isSelected ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                  background: 'var(--bg-raised)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <img
                    src={QBOT_AVATAR_MAP[bot.avatar] ?? qoduck1}
                    alt={bot.name}
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 9999,
                      background: 'var(--bg-app)',
                      padding: 4,
                      flexShrink: 0,
                    }}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {bot.name}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-faint)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {bot.modelId} · {EFFORT_LABELS[bot.effort] ?? bot.effort}
                    </div>
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {sessionCount} runs
                  </span>
                </div>

                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', minHeight: 34 }}>
                  {bot.description || bot.systemPrompt.slice(0, 100)}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {bot.tools.slice(0, 5).map((tool) => (
                    <span
                      key={tool}
                      style={{
                        fontSize: 11,
                        padding: '2px 7px',
                        borderRadius: 6,
                        background: 'var(--bg-app)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--text-muted)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <Wrench size={10} /> {tool}
                    </span>
                  ))}
                  {bot.tools.length > 5 && (
                    <span style={{ fontSize: 11, color: 'var(--text-faint)' }}>
                      +{bot.tools.length - 5}
                    </span>
                  )}
                </div>

                {bot.workspace && (
                  <div style={{ fontSize: 11.5, color: 'var(--text-faint)', display: 'flex', alignItems: 'center', gap: 5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <Folder size={12} style={{ flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{bot.workspace}</span>
                  </div>
                )}

                <div
                  style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 'auto', paddingTop: 4 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    data-testid="qbot-run-btn"
                    className="qv-btn qv-btn-accent"
                    style={{ flex: 1, height: 28, justifyContent: 'center' }}
                    onClick={() => void handleRunBot(bot)}
                  >
                    <Play size={12} /> Run
                  </button>
                  <button
                    type="button"
                    data-testid="qbot-edit-btn"
                    className="qv-btn"
                    title="Edit QBot"
                    style={{ height: 28, padding: '0 8px' }}
                    onClick={() => openEditModal(bot)}
                  >
                    <Edit3 size={13} />
                  </button>
                  <button
                    type="button"
                    data-testid="qbot-duplicate-btn"
                    className="qv-btn"
                    title="Duplicate QBot"
                    style={{ height: 28, padding: '0 8px' }}
                    onClick={async () => {
                      const dup = await duplicateQBot(bot.id);
                      if (dup) pushToast(`Duplicated "${dup.name}"`, 'success');
                    }}
                  >
                    <Copy size={13} />
                  </button>
                  <button
                    type="button"
                    data-testid="qbot-delete-btn"
                    className="qv-btn"
                    title="Delete QBot"
                    style={{ height: 28, padding: '0 8px', color: 'var(--danger-soft)' }}
                    onClick={() => setConfirmDeleteBot(bot)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {activeBot && (
          <div
            data-testid="qbot-history-section"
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
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <MessageSquare size={15} style={{ color: 'var(--accent)' }} />
                <span style={{ fontSize: 14, fontWeight: 600 }}>
                  Session History · {activeBot.name} ({botSessions.length})
                </span>
              </div>
            </div>

            {botSessions.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-faint)' }}>
                No sessions started with {activeBot.name} yet. Click Run to launch a role session.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {botSessions.map((sess) => (
                  <button
                    key={sess.id}
                    type="button"
                    className="task-row"
                    style={{
                      padding: '8px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-app)',
                    }}
                    onClick={() => {
                      setActiveTaskId(sess.id);
                      navigate('chat', { taskId: sess.id });
                    }}
                  >
                    <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {sess.title}
                    </span>
                    <span style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>
                      {sess.modelId} · {new Date(sess.updatedAt).toLocaleString()}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {confirmDeleteBot && (
        <div className="modal-backdrop" onClick={() => setConfirmDeleteBot(null)}>
          <div
            data-testid="qbot-delete-confirm-modal"
            className="modal-card"
            style={{ width: 400, maxWidth: '90vw', padding: 20, gap: 14 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 600 }}>
              Delete QBot &ldquo;{confirmDeleteBot.name}&rdquo;?
            </h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
              This removes the bot definition from ~/.qoder-vibe/qbots.json. Existing chat sessions are preserved.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="qv-btn" onClick={() => setConfirmDeleteBot(null)}>
                Cancel
              </button>
              <button
                type="button"
                data-testid="qbot-confirm-delete-btn"
                className="qv-btn"
                style={{ background: 'var(--danger)', color: '#fff', borderColor: 'var(--danger)' }}
                onClick={async () => {
                  const target = confirmDeleteBot;
                  setConfirmDeleteBot(null);
                  await deleteQBot(target.id);
                  pushToast(`Deleted QBot "${target.name}"`, 'info');
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      <QBotEditorModal />
    </div>
  );
};
