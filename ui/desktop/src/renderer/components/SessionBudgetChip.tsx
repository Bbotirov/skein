import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Gauge, X } from 'lucide-react';
import {
  computeSessionBudgetUsage,
  evaluateSessionBudget,
  hasActiveBudgetLimits,
  type SessionBudgetMode,
} from '../../shared/sessionBudget';
import { useBudgetStore } from '../store/budgetStore';
import { useAppStore } from '../store/appStore';
import type { TaskItem } from '../store/sessionStore';

function positiveIntOrUndefined(raw: string): number | undefined {
  const n = Number(raw.trim());
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.floor(n);
}

export const SessionBudgetChip: React.FC<{ task: TaskItem }> = ({ task }) => {
  const { t } = useTranslation();
  const budget = useBudgetStore((s) => s.budgetsByTask[task.id]);
  const setBudget = useBudgetStore((s) => s.setBudget);
  const clearBudget = useBudgetStore((s) => s.clearBudget);
  const pushToast = useAppStore((s) => s.pushToast);

  const [open, setOpen] = useState(false);
  const [turnsInput, setTurnsInput] = useState('');
  const [minutesInput, setMinutesInput] = useState('');
  const [tokensInput, setTokensInput] = useState('');
  const [mode, setMode] = useState<SessionBudgetMode>('soft');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const containerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    setTurnsInput(budget?.maxTurns ? String(budget.maxTurns) : '');
    setMinutesInput(budget?.maxMinutes ? String(budget.maxMinutes) : '');
    setTokensInput(budget?.maxTokens ? String(budget.maxTokens) : '');
    setMode(budget?.mode ?? 'soft');
  }, [open, budget]);

  useEffect(() => {
    if (!budget?.maxMinutes) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, [budget?.maxMinutes]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const active = hasActiveBudgetLimits(budget);
  const usage = computeSessionBudgetUsage(task.messages, budget?.startedAt, nowMs);
  const status = active && budget ? evaluateSessionBudget(budget, usage) : null;
  const pct = status ? Math.min(999, Math.round(status.maxRatio * 100)) : 0;

  const chipStyle: React.CSSProperties | undefined =
    status?.level === 'exceeded'
      ? { borderColor: 'var(--danger)', color: 'var(--danger-soft)', background: 'var(--danger-dim)' }
      : status?.level === 'warn'
        ? { borderColor: 'var(--warn)', color: 'var(--warn)', background: 'var(--warn-dim)' }
        : undefined;

  const handleSave = () => {
    const nextConfig = {
      maxTurns: positiveIntOrUndefined(turnsInput),
      maxMinutes: positiveIntOrUndefined(minutesInput),
      maxTokens: positiveIntOrUndefined(tokensInput),
      mode,
      startedAt: Date.now(),
    };
    if (!hasActiveBudgetLimits(nextConfig)) {
      clearBudget(task.id);
      setOpen(false);
      return;
    }
    setBudget(task.id, nextConfig);
    pushToast(t('s26.budget.savedToast'), 'success');
    setOpen(false);
  };

  const handleClear = () => {
    clearBudget(task.id);
    pushToast(t('s26.budget.clearedToast'), 'info');
    setOpen(false);
  };

  return (
    <span ref={containerRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        type="button"
        className="header-mode-chip"
        data-testid="budget-chip"
        data-active={active ? 'true' : 'false'}
        data-level={status?.level ?? 'none'}
        data-mode={budget?.mode ?? 'none'}
        aria-expanded={open}
        title={t('s26.budget.tooltip')}
        style={chipStyle}
        onClick={() => setOpen((v) => !v)}
      >
        <Gauge size={12} />
        <span>
          {active
            ? `${t('s26.budget.chip')} · ${pct}%`
            : t('s26.budget.chip')}
        </span>
      </button>

      {open && (
        <div
          className="menu-popup"
          data-testid="budget-popover"
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            marginTop: 6,
            width: 288,
            padding: 12,
            zIndex: 80,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
              {t('s26.budget.title')}
            </span>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('common.close')}
              style={{ width: 22, height: 22 }}
              onClick={() => setOpen(false)}
            >
              <X size={13} />
            </button>
          </div>

          <div
            data-testid="budget-usage-summary"
            style={{
              fontSize: 11.5,
              color: 'var(--text-muted)',
              background: 'var(--bg-raised)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 6,
              padding: '6px 8px',
            }}
          >
            {t('s26.budget.usageSummary', {
              turns: usage.turns,
              minutes: Math.floor(usage.elapsedMinutes),
              tokens: usage.totalTokens.toLocaleString(),
            })}
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5, color: 'var(--text-secondary)' }}>
            <span>{t('s26.budget.maxTurns')}</span>
            <input
              type="number"
              min={1}
              className="qv-input"
              data-testid="budget-max-turns"
              placeholder={t('s26.budget.unlimited')}
              value={turnsInput}
              onChange={(e) => setTurnsInput(e.target.value)}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5, color: 'var(--text-secondary)' }}>
            <span>{t('s26.budget.maxMinutes')}</span>
            <input
              type="number"
              min={1}
              className="qv-input"
              data-testid="budget-max-minutes"
              placeholder={t('s26.budget.unlimited')}
              value={minutesInput}
              onChange={(e) => setMinutesInput(e.target.value)}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5, color: 'var(--text-secondary)' }}>
            <span>{t('s26.budget.maxTokens')}</span>
            <input
              type="number"
              min={100}
              step={500}
              className="qv-input"
              data-testid="budget-max-tokens"
              placeholder={t('s26.budget.unlimited')}
              value={tokensInput}
              onChange={(e) => setTokensInput(e.target.value)}
            />
          </label>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{t('s26.budget.modeLabel')}</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                data-testid="budget-mode-soft"
                aria-pressed={mode === 'soft'}
                className={mode === 'soft' ? 'btn-primary' : 'btn-outline'}
                style={{ flex: 1, height: 28, fontSize: 11.5 }}
                onClick={() => setMode('soft')}
              >
                {t('s26.budget.modeSoft')}
              </button>
              <button
                type="button"
                data-testid="budget-mode-hard"
                aria-pressed={mode === 'hard'}
                className={mode === 'hard' ? 'btn-primary' : 'btn-outline'}
                style={{ flex: 1, height: 28, fontSize: 11.5 }}
                onClick={() => setMode('hard')}
              >
                {t('s26.budget.modeHard')}
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, marginTop: 2 }}>
            <button
              type="button"
              data-testid="budget-clear-btn"
              className="btn-outline"
              style={{ height: 28, padding: '0 10px', fontSize: 11.5 }}
              onClick={handleClear}
            >
              {t('s26.budget.clearLimit')}
            </button>
            <button
              type="button"
              data-testid="budget-save-btn"
              className="btn-primary"
              style={{ height: 28, padding: '0 12px', fontSize: 11.5 }}
              onClick={handleSave}
            >
              {t('common.save')}
            </button>
          </div>
        </div>
      )}
    </span>
  );
};
