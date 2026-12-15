import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Sparkles, Wand2, X } from 'lucide-react';
import type { TaskItem } from '../store/sessionStore';
import { useSettingsStore } from '../store/settingsStore';
import { useAppStore } from '../store/appStore';
import {
  SKILL_SUGGESTION_DISMISSED_KEY,
  analyzeTaskForSkill,
  isSuggestionOffered,
  parseDismissedSuggestions,
  type ExistingSkillLike,
  type TaskSkillInput,
} from '../../shared/skillEvolution';

function loadDismissed(): string[] {
  try {
    return parseDismissedSuggestions(typeof localStorage !== 'undefined' ? localStorage.getItem(SKILL_SUGGESTION_DISMISSED_KEY) : null);
  } catch {
    return [];
  }
}

/** S22c-K: offline "Create skill from this task" card for a completed task with repeatable steps. */
export const SkillSuggestionCard: React.FC<{ task: TaskItem }> = ({ task }) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const enabled = useSettingsStore((s) => s.settings.taskRuntime.skillEvolutionSuggestions);
  const updateSettings = useSettingsStore((s) => s.update);
  const [dismissed, setDismissed] = useState<string[]>(() => loadDismissed());
  const [existingSkills, setExistingSkills] = useState<ExistingSkillLike[]>([]);
  const [hooksRuns, setHooksRuns] = useState(0);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastFingerprint, setLastFingerprint] = useState('');

  // Load existing skills + hook usage (local IPC only) whenever the task changes or finishes.
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const skills = (await window.qoder?.knowledge?.listSkills?.(task.cwd || undefined)) ?? [];
        if (alive) setExistingSkills(skills.map((s) => ({ name: s.name, slug: s.slug })));
      } catch {
        if (alive) setExistingSkills([]);
      }
      try {
        const turns = (await window.qoder?.hooks?.turns?.(task.id)) ?? [];
        if (alive) setHooksRuns(turns.reduce((sum, turn) => sum + (Array.isArray(turn.runs) ? turn.runs.length : 0), 0));
      } catch {
        if (alive) setHooksRuns(0);
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [task.id, task.cwd, task.status, task.messages.length]);

  const input = useMemo<TaskSkillInput>(() => {
    let hooksLeft = hooksRuns;
    return {
      sessionId: task.id,
      title: task.title,
      status: task.status,
      cwd: task.cwd,
      messages: task.messages.map((m) => {
        const text = m.blocks
          .filter((b): b is Extract<typeof b, { type: 'text' }> => b.type === 'text')
          .map((b) => b.text)
          .join('\n');
        const tools = m.blocks
          .filter((b): b is Extract<typeof b, { type: 'tool_group' }> => b.type === 'tool_group')
          .flatMap((g) =>
            g.tools.map((tool) => ({
              name: tool.rawName || (tool.extension ? `${tool.extension}__${tool.name}` : tool.name),
              status: tool.status,
              summary: tool.summary,
            })),
          );
        let hooks = 0;
        if (m.role === 'assistant' && hooksLeft > 0) {
          hooks = hooksLeft;
          hooksLeft = 0;
        }
        return { role: m.role, text, tools, ...(hooks ? { hooks } : {}) };
      }),
    };
  }, [task.id, task.title, task.status, task.cwd, task.messages, hooksRuns]);

  const suggestion = useMemo(() => (task.sideTask ? null : analyzeTaskForSkill(input)), [input, task.sideTask]);
  const offered = isSuggestionOffered(suggestion, { enabled, existingSkills, dismissed });

  useEffect(() => {
    if (!suggestion) return;
    if (suggestion.fingerprint !== lastFingerprint) {
      setLastFingerprint(suggestion.fingerprint);
      setName(suggestion.draft.name);
      setDescription(suggestion.draft.description);
      setBody(suggestion.draft.body);
    }
  }, [suggestion, lastFingerprint]);

  if (!offered || !suggestion) return null;

  const persistDismissed = (next: string[]) => {
    const trimmed = next.slice(-200);
    setDismissed(trimmed);
    try {
      localStorage.setItem(SKILL_SUGGESTION_DISMISSED_KEY, JSON.stringify(trimmed));
    } catch {
      // storage unavailable: hidden for this mount only
    }
  };

  const handleCreate = async () => {
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    const trimmedBody = body.trim();
    if (!trimmedName || !trimmedDescription || !trimmedBody || busy) return;
    setBusy(true);
    try {
      const created = await window.qoder.knowledge.createSkill({
        name: trimmedName,
        description: trimmedDescription,
        body: trimmedBody,
      });
      persistDismissed([...dismissed, suggestion.fingerprint]);
      setExistingSkills((prev) => [...prev, { name: created.name, slug: created.slug }]);
      pushToast(t('s22d.skillEvolution.created', { name: created.name }), 'success');
    } catch (err) {
      pushToast(t('s22d.skillEvolution.createFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDismiss = () => {
    persistDismissed([...dismissed, suggestion.fingerprint]);
    pushToast(t('s22d.skillEvolution.dismissed'), 'info');
  };

  const handleNever = async () => {
    persistDismissed([...dismissed, suggestion.fingerprint]);
    try {
      await updateSettings({ taskRuntime: { skillEvolutionSuggestions: false } });
    } catch {
      // the settings store shows save errors itself
    }
  };

  return (
    <div
      data-testid="skill-suggestion-card"
      data-session-id={task.id}
      data-fingerprint={suggestion.fingerprint}
      style={{
        marginBottom: 10,
        padding: '12px 14px',
        borderRadius: 12,
        border: '1px solid var(--accent-border)',
        background: 'var(--bg-raised)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <span className="settings-icon-box" aria-hidden="true">
          <Sparkles size={14} style={{ color: 'var(--accent)' }} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 600 }}>{t('s22d.skillEvolution.title')}</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>{t('s22d.skillEvolution.subtitle')}</div>
        </div>
        <span style={{ fontSize: 11.5, color: 'var(--text-faint)', whiteSpace: 'nowrap' }}>
          {suggestion.signals.toolCalls} tools · {suggestion.signals.uniqueTools} unique
        </span>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input
          className="qv-input"
          data-testid="skill-suggestion-name"
          aria-label={t('s22d.skillEvolution.name')}
          placeholder={t('s22d.skillEvolution.name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          style={{ flex: '1 1 200px', height: 30, fontSize: 12.5 }}
        />
        <input
          className="qv-input"
          data-testid="skill-suggestion-description"
          aria-label={t('s22d.skillEvolution.description')}
          placeholder={t('s22d.skillEvolution.description')}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          style={{ flex: '2 1 320px', height: 30, fontSize: 12.5 }}
        />
      </div>
      <textarea
        className="qv-input"
        data-testid="skill-suggestion-body"
        aria-label={t('s22d.skillEvolution.steps')}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={7}
        spellCheck={false}
        style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5, lineHeight: 1.45, resize: 'vertical', minHeight: 110 }}
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="qv-btn qv-btn-primary"
          data-testid="skill-suggestion-create"
          disabled={busy || !name.trim() || !description.trim() || !body.trim()}
          onClick={() => void handleCreate()}
        >
          <Wand2 size={13} />
          <span>{t('s22d.skillEvolution.create')}</span>
        </button>
        <button type="button" className="qv-btn" data-testid="skill-suggestion-dismiss" onClick={handleDismiss}>
          <X size={13} />
          <span>{t('s22d.skillEvolution.dismiss')}</span>
        </button>
        <button type="button" className="qv-btn" data-testid="skill-suggestion-never" onClick={() => void handleNever()}>
          <span>{t('s22d.skillEvolution.never')}</span>
        </button>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>{t('s22d.skillEvolution.suggestionReady')}</span>
      </div>
    </div>
  );
};
