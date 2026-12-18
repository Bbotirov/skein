import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ListTodo, Loader2, Target, X } from 'lucide-react';
import { useGoalStore } from '../store/goalStore';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';

interface PlanCardProps {
  taskId: string;
}

/** "Plan ready" card above the composer: the plan text with Approve / Reject (and a revise path). */
export const PlanCard: React.FC<PlanCardProps> = ({ taskId }) => {
  const { t } = useTranslation();
  const plan = useSessionStore((s) => s.planByTask[taskId]);
  const busy = useSessionStore((s) => {
    const task = s.tasks.find((x) => x.id === taskId);
    return task?.status === 'running' || task?.status === 'waiting';
  });
  const approvePlan = useSessionStore((s) => s.approvePlan);
  const rejectPlan = useSessionStore((s) => s.rejectPlan);
  const revisePlan = useSessionStore((s) => s.revisePlan);
  const dismissPlan = useSessionStore((s) => s.dismissPlan);
  const [feedback, setFeedback] = useState('');

  if (!plan) return null;

  if (plan.status === 'drafting') {
    return (
      <div className="plan-card plan-card-compact" data-testid="plan-card" data-status="drafting">
        <Loader2 size={13} className="spin" />
        <span>{t('planCard.drafting')}</span>
      </div>
    );
  }

  if (plan.status === 'discarded' || plan.status === 'approved') {
    return (
      <div className="plan-card plan-card-compact" data-testid="plan-card" data-status={plan.status}>
        {plan.status === 'approved' ? <Check size={13} className="plan-card-icon-ok" aria-hidden="true" /> : <X size={13} aria-hidden="true" />}
        <span>{plan.status === 'approved' ? `${t('planCard.approvedTitle')} · ${t('planCard.approvedNote')}` : t('planCard.discarded')}</span>
        <button type="button" className="plan-card-close" data-testid="plan-card-close" aria-label={t('planCard.close')} onClick={() => dismissPlan(taskId)}>
          <X size={12} aria-hidden="true" />
        </button>
      </div>
    );
  }

  const rejected = plan.status === 'rejected';
  return (
    <div className="plan-card" data-testid="plan-card" data-status={plan.status} role="dialog" aria-label={rejected ? t('planCard.rejectedTitle') : t('planCard.readyTitle')}>
      <div className="plan-card-head">
        <ListTodo size={14} className="plan-card-icon-info" aria-hidden="true" />
        <span className="plan-card-title">{rejected ? t('planCard.rejectedTitle') : t('planCard.readyTitle')}</span>
        {plan.blockedTools.length > 0 && (
          <span className="plan-card-blocked" data-testid="plan-card-blocked">
            {t('planCard.blocked', { tools: [...new Set(plan.blockedTools)].join(', ') })}
          </span>
        )}
      </div>
      <pre className="plan-card-text" data-testid="plan-card-text">{plan.text}</pre>
      <textarea
        className="qv-input plan-card-feedback"
        data-testid="plan-card-feedback"
        placeholder={t('planCard.feedback')}
        value={feedback}
        rows={2}
        onChange={(e) => setFeedback(e.target.value)}
      />
      <div className="plan-card-actions">
        {rejected ? (
          <button
            type="button"
            className="qv-btn"
            data-testid="plan-card-revise"
            disabled={busy}
            onClick={() => {
              rejectPlan(taskId, feedback);
              void revisePlan(taskId);
              setFeedback('');
            }}
          >
            {t('planCard.revise')}
          </button>
        ) : (
          <button
            type="button"
            className="qv-btn"
            data-testid="plan-card-reject"
            disabled={busy}
            onClick={() => rejectPlan(taskId, feedback)}
          >
            {t('planCard.reject')}
          </button>
        )}
        <button
          type="button"
          className="qv-btn"
          data-testid="plan-card-approve-goal"
          title={t('s24.goal.executePlanHint')}
          disabled={busy}
          onClick={() => {
            void (async () => {
              try {
                const existing = useGoalStore.getState().goals[taskId];
                await useGoalStore.getState().save(taskId, {
                  text: existing?.text || planGoalText(plan.text),
                  limit: existing?.limit ?? null,
                  autoContinue: true,
                });
                await approvePlan(taskId);
              } catch (err) {
                useAppStore.getState().pushToast(err instanceof Error ? err.message : String(err), 'error');
              }
            })();
          }}
        >
          <Target size={13} aria-hidden="true" /> {t('s24.goal.executePlan')}
        </button>
        <button
          type="button"
          className="qv-btn qv-btn-primary"
          data-testid="plan-card-approve"
          disabled={busy}
          onClick={() => void approvePlan(taskId)}
        >
          <Check size={13} aria-hidden="true" /> {t('planCard.approve')}
        </button>
      </div>
    </div>
  );
};

/** The goal for "Execute plan in Goal mode": the approved plan, cut to the goal text limit. */
function planGoalText(plan: string): string {
  const text = `Carry out the approved plan to the end:\n${plan.trim()}`;
  return text.length > 2000 ? `${text.slice(0, 1997)}...` : text;
}
