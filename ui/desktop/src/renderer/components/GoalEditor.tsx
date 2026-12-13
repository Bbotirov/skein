import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Square, Target, X } from 'lucide-react';
import { formatGoalProgress, type GoalLimitKind } from '../../shared/goal';
import { useGoalLoop, useGoalStore, useTaskGoal } from '../store/goalStore';
import { useSessionStore } from '../store/sessionStore';
import { useAppStore } from '../store/appStore';
import { Select } from './ui/Select';

interface GoalChipProps {
  taskId: string;
}

/** Header chip: shows the task goal and progress, opens the editor. */
export const GoalChip: React.FC<GoalChipProps> = ({ taskId }) => {
  const { t } = useTranslation();
  const goal = useTaskGoal(taskId);
  const load = useGoalStore((s) => s.load);
  const editorTaskId = useGoalStore((s) => s.editorTaskId);
  const openEditor = useGoalStore((s) => s.openEditor);

  useEffect(() => {
    void load(taskId).catch(() => undefined);
  }, [taskId, load]);

  const loop = useGoalLoop(taskId);
  const stopTask = useSessionStore((s) => s.stopTask);
  const taskBusy = useSessionStore((s) => {
    const task = s.tasks.find((x) => x.id === taskId);
    return task?.status === 'running' || task?.status === 'waiting';
  });
  const open = editorTaskId === taskId;
  const label = goal ? `${t('goal.chip')} · ${formatGoalProgress(goal)}` : t('goal.chip');
  const looping = Boolean(goal?.autoContinue && loop?.state === 'continue');
  const loopActive = Boolean(goal?.autoContinue && (looping || taskBusy));
  return (
    <span style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        type="button"
        className="header-mode-chip"
        data-testid="header-goal-chip"
        data-kind="goal"
        data-active={goal ? 'true' : 'false'}
        data-goal-status={goal?.status ?? 'none'}
        aria-expanded={open}
        title={goal ? goal.text : t('goal.setTitle')}
        onClick={() => openEditor(open ? null : taskId)}
      >
        <Target size={12} />
        {label}
        {goal?.autoContinue && loop && (
          <span className="qv-goal-loop" data-testid="goal-loop-state" data-state={loop.state}>
            {t(`s24.goal.state.${loop.state}`, { n: loop.autoTurn, max: loop.maxAuto })}
          </span>
        )}
      </button>
      {loopActive && (
        <button
          type="button"
          className="qv-btn qv-btn-outline-danger qv-goal-stop"
          data-testid="goal-loop-stop"
          title={t('s24.goal.stopHint')}
          onClick={() => {
            useGoalStore.getState().stopLoop(taskId);
            if (taskBusy) stopTask(taskId);
          }}
        >
          <Square size={11} /> {t('s24.goal.stop')}
        </button>
      )}
      {open && <GoalEditor taskId={taskId} onClose={() => openEditor(null)} />}
    </span>
  );
};

interface GoalEditorProps {
  taskId: string;
  onClose: () => void;
}

export const GoalEditor: React.FC<GoalEditorProps> = ({ taskId, onClose }) => {
  const { t } = useTranslation();
  const goal = useTaskGoal(taskId);
  const save = useGoalStore((s) => s.save);
  const clear = useGoalStore((s) => s.clear);
  const pushToast = useAppStore((s) => s.pushToast);
  const [text, setText] = useState(goal?.text ?? '');
  const [kind, setKind] = useState<'none' | GoalLimitKind>(goal?.limit?.kind ?? 'none');
  const [value, setValue] = useState(String(goal?.limit?.value ?? ''));
  const [error, setError] = useState<string | null>(null);
  const [autoContinue, setAutoContinue] = useState(Boolean(goal?.autoContinue));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async () => {
    setError(null);
    try {
      await save(taskId, {
        text,
        limit: kind === 'none' ? null : { kind, value: Number(value) },
        autoContinue,
      });
      pushToast(t('goal.saved'), 'success');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err));
    }
  };

  return (
    <div className="goal-editor" data-testid="goal-editor" role="dialog" aria-label={t('goal.setTitle')}>
      <div className="goal-editor-head">
        <Target size={13} style={{ color: 'var(--accent)' }} />
        <span>{t('goal.setTitle')}</span>
        <button type="button" className="plan-card-close" aria-label={t('planCard.close')} onClick={onClose}>
          <X size={12} />
        </button>
      </div>
      <textarea
        className="qv-input"
        data-testid="goal-editor-text"
        rows={3}
        autoFocus
        placeholder={t('goal.placeholder')}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="goal-editor-row">
        <label htmlFor="goal-limit-kind">{t('goal.limit')}</label>
        <Select
          id="goal-limit-kind"
          className="qv-select"
          data-testid="goal-editor-kind"
          value={kind}
          onChange={(e) => setKind(e.target.value as 'none' | GoalLimitKind)}
        >
          <option value="none">{t('goal.noLimit')}</option>
          <option value="turns">{t('goal.turns')}</option>
          <option value="tokens">{t('goal.tokens')}</option>
        </Select>
        {kind !== 'none' && (
          <input
            className="qv-input"
            data-testid="goal-editor-value"
            type="number"
            min={1}
            step={1}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        )}
      </div>
      <label className="goal-editor-row qv-goal-auto">
        <input type="checkbox" data-testid="goal-editor-auto" checked={autoContinue} onChange={(e) => setAutoContinue(e.target.checked)} />
        <span>{t('s24.goal.auto')}</span>
      </label>
      {autoContinue && <div className="goal-editor-progress">{t('s24.goal.autoHint')}</div>}
      {goal && (
        <div className="goal-editor-progress" data-testid="goal-editor-progress">
          {t('goal.progress', { progress: formatGoalProgress(goal) })}
          {goal.status === 'limit_reached' && <strong data-testid="goal-limit-reached"> · {t('goal.limitReached')}</strong>}
        </div>
      )}
      {error && <div className="goal-editor-error" data-testid="goal-editor-error">{error}</div>}
      <div className="plan-card-actions">
        {goal && (
          <button
            type="button"
            className="qv-btn"
            data-testid="goal-editor-clear"
            onClick={() => {
              void clear(taskId).then(() => {
                pushToast(t('goal.cleared'), 'info');
                onClose();
              });
            }}
          >
            {t('goal.clear')}
          </button>
        )}
        <button type="button" className="qv-btn qv-btn-primary" data-testid="goal-editor-save" onClick={() => void submit()}>
          {t('goal.save')}
        </button>
      </div>
    </div>
  );
};
