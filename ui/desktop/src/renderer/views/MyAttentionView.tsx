import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, SlidersHorizontal } from 'lucide-react';
import qoduck2 from '../../../resources/branding/Qoduck02-D2T2IjPH.webp';
import { TaskLine } from '../components/TaskLine';
import { findTaskWorkspace } from '../components/sidebarTaskFilter';
import { resolveSidebarTaskState } from '../components/sidebarTaskState';
import { EmptyState } from '../components/ui/EmptyState';
import { onTabListKeyDown } from '../components/ui/tabList';
import { useAttentionBadge } from '../hooks/useAttentionBadge';
import { useAppStore } from '../store/appStore';
import { useSessionStore, type TaskItem } from '../store/sessionStore';
import { countFinishedToday, sortByUrgency } from './attentionList';

type AttentionTab = 'now' | 'history';

export function MyAttentionView() {
  const { t } = useTranslation();
  const navigate = useAppStore((s) => s.navigate);
  const pushToast = useAppStore((s) => s.pushToast);
  const tasks = useSessionStore((s) => s.tasks);
  const workspaces = useSessionStore((s) => s.workspaces);
  const pendingApprovals = useSessionStore((s) => s.pendingApprovals);
  const setActiveTaskId = useSessionStore((s) => s.setActiveTaskId);
  const refreshSessions = useSessionStore((s) => s.initFromMain);
  const { askUserTaskId } = useAttentionBadge();

  const [tab, setTab] = useState<AttentionTab>('now');
  const [query, setQuery] = useState('');

  const stateOf = (task: TaskItem) =>
    resolveSidebarTaskState(task, { pendingApprovalIds: pendingApprovals, askUserTaskId });
  const now = new Date();
  const q = query.trim().toLowerCase();
  const active = tasks.filter((task) => !task.archived);
  const found = active.filter((task) => !q || task.title.toLowerCase().includes(q));
  const lists: Record<AttentionTab, TaskItem[]> = {
    now: sortByUrgency(
      found.filter((task) => {
        const state = stateOf(task);
        return state === 'question' || state === 'approval' || Boolean(task.unread);
      }),
      stateOf,
    ),
    history: [...found].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
  };
  const shown = lists[tab];

  const open = (taskId: string) => {
    setActiveTaskId(taskId);
    navigate('chat', { taskId });
  };

  return (
    <div className="attention-view" data-testid="attention-view">
      <div className="attention-inner">
        <div className="attention-header">
          <div className="attention-heading">
            <h1 className="attention-title">{t('s28.attention.title', { count: lists.now.length })}</h1>
            <div className="attention-subtitle">
              {t('views.myAttentionHandled', { count: countFinishedToday(active, stateOf, now) })}
            </div>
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
              data-active={tab === k ? 'true' : undefined}
              onClick={() => setTab(k)}
            >
              {t(k === 'now' ? 'views.tabNow' : 'views.tabHistory')} ({lists[k].length})
            </button>
          ))}
        </div>

        <div role="tabpanel" id="attention-panel" aria-labelledby={`attention-tab-${tab}`} className="attention-panel">
          {shown.length === 0 ? (
            <EmptyState
              icon={<img src={qoduck2} alt={t('s28.attention.emptyAlt')} className="attention-empty-duck" />}
              title={t('views.myAttentionEmpty')}
              description={t('views.myAttentionPresent')}
              testId="attention-empty"
            />
          ) : (
            <ul className="continue-list">
              {shown.map((task) => {
                const approval = pendingApprovals[task.id];
                return (
                  <li key={task.id} data-testid="attention-item" data-task-id={task.id}>
                    <TaskLine
                      task={task}
                      state={stateOf(task)}
                      workspace={findTaskWorkspace(task, workspaces)}
                      now={now}
                      testId="attention-open"
                      request={approval ? approval.summary || t('s28.attention.approvalBadge', { tool: approval.toolName }) : undefined}
                      actionLabel={t('s28.attention.open')}
                      onOpen={() => open(task.id)}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
