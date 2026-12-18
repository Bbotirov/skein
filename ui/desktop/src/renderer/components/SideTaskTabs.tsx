import React from 'react';
import { useTranslation } from 'react-i18next';
import { MessageSquareText, Plus, X } from 'lucide-react';
import type { TaskItem } from '../store/sessionStore';
import { isSideTaskExpired } from '../../shared/sideTasks';

export interface SideTaskTabsProps {
  tabs: TaskItem[];
  activeSideId: string | null;
  now: number;
  canAdd: boolean;
  onSelect: (sideId: string | null) => void;
  onClose: (side: TaskItem) => void;
  onAdd: () => void;
}

function shortTitle(title: string): string {
  return title.replace(/^Side:\s*/i, '').trim() || 'Side task';
}

/**
 * S22a-C: Main task + up to 5 side tasks in the task area. Each side tab is its own Goose session;
 * the main task keeps running in the background untouched.
 */
export const SideTaskTabs: React.FC<SideTaskTabsProps> = ({ tabs, activeSideId, now, canAdd, onSelect, onClose, onAdd }) => {
  const { t } = useTranslation();
  const onTabListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([disabled])'));
    if (items.length === 0) return;
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : (at + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
    items[next].focus();
    items[next].click();
  };

  return (
    <div
      data-testid="side-task-tabs"
      className="side-task-tabs"
      role="tablist"
      aria-label={t('s22a.sideTasks.tabsLabel')}
      onKeyDown={onTabListKeyDown}
    >
      <button
        type="button"
        role="tab"
        className="side-tab side-tab--main"
        data-testid="side-tab-main"
        aria-selected={!activeSideId}
        data-active={!activeSideId ? 'true' : 'false'}
        tabIndex={!activeSideId ? 0 : -1}
        onClick={() => onSelect(null)}
      >
        {t('s22a.sideTasks.mainTab')}
      </button>
      {tabs.map((tab) => {
        const active = activeSideId === tab.id;
        const expired = isSideTaskExpired(tab.createdAt, now);
        const running = tab.status === 'running' || tab.status === 'waiting';
        const label = shortTitle(tab.title);
        return (
          <div
            key={tab.id}
            className="side-tab-wrap"
            data-testid={`side-tab-wrap-${tab.id}`}
            data-active={active ? 'true' : 'false'}
            data-expired={expired ? 'true' : 'false'}
          >
            <button
              type="button"
              role="tab"
              className="side-tab"
              data-testid={`side-tab-${tab.id}`}
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              disabled={expired}
              title={
                expired
                  ? `${tab.title} — ${t('s22a.sideTasks.expired')}`
                  : tab.sideContext
                    ? `${tab.title}\n${t('s22a.sideTasks.inheritedTitle', { summary: tab.sideContext })}`
                    : tab.title
              }
              onClick={() => {
                if (!expired) onSelect(tab.id);
              }}
            >
              <MessageSquareText size={12} className="side-tab-icon" aria-hidden="true" />
              <span className="side-tab-label">{label}</span>
              {running && (
                <span
                  data-testid="side-tab-running"
                  className="side-tab-running"
                  aria-label={t('s22a.sideTasks.running')}
                />
              )}
              {expired && (
                <span data-testid="side-tab-expired" className="side-tab-expired">
                  {t('s22a.sideTasks.expired')}
                </span>
              )}
            </button>
            <button
              type="button"
              className="side-tab-close"
              data-testid={`side-tab-close-${tab.id}`}
              aria-label={`${t('s22a.sideTasks.closeTabTitle')} ${label}`}
              title={t('s22a.sideTasks.closeTabTitle')}
              onClick={() => onClose(tab)}
            >
              <X size={12} aria-hidden="true" />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        className="side-tab-add"
        data-testid="side-tab-add"
        aria-label={t('s22a.sideTasks.addTab')}
        title={canAdd ? `${t('s22a.sideTasks.openSide')} — ${t('s22a.sideTasks.openSideHint')}` : t('s22a.sideTasks.limitReached')}
        disabled={!canAdd}
        onClick={() => {
          if (canAdd) onAdd();
        }}
      >
        <Plus size={13} aria-hidden="true" />
      </button>
    </div>
  );
};
