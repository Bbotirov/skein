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
  return (
    <div
      data-testid="side-task-tabs"
      role="tablist"
      aria-label={t('s22a.sideTasks.tabsLabel')}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        padding: '5px 12px 0',
        borderBottom: '1px solid var(--border-subtle)',
        overflowX: 'auto',
        flexShrink: 0,
        minHeight: 34,
      }}
    >
      <button
        type="button"
        role="tab"
        data-testid="side-tab-main"
        aria-selected={!activeSideId}
        data-active={!activeSideId ? 'true' : 'false'}
        onClick={() => onSelect(null)}
        style={{
          height: 28,
          padding: '0 10px',
          borderRadius: '8px 8px 0 0',
          fontSize: 12,
          fontWeight: 500,
          whiteSpace: 'nowrap',
          color: !activeSideId ? 'var(--text-primary)' : 'var(--text-muted)',
          background: !activeSideId ? 'var(--bg-raised)' : 'transparent',
          borderBottom: !activeSideId ? '2px solid var(--accent)' : '2px solid transparent',
        }}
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
            data-testid={`side-tab-wrap-${tab.id}`}
            data-active={active ? 'true' : 'false'}
            data-expired={expired ? 'true' : 'false'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 2,
              height: 28,
              borderRadius: '8px 8px 0 0',
              background: active ? 'var(--bg-raised)' : 'transparent',
              borderBottom: active ? '2px solid var(--accent)' : '2px solid transparent',
              flexShrink: 0,
              maxWidth: 230,
            }}
          >
            <button
              type="button"
              role="tab"
              data-testid={`side-tab-${tab.id}`}
              aria-selected={active}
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
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                height: 28,
                padding: '0 4px 0 9px',
                fontSize: 12,
                fontWeight: 500,
                whiteSpace: 'nowrap',
                color: expired ? 'var(--text-faint)' : active ? 'var(--text-primary)' : 'var(--text-muted)',
                minWidth: 0,
                cursor: expired ? 'not-allowed' : 'pointer',
              }}
            >
              <MessageSquareText size={12} style={{ flexShrink: 0, color: active ? 'var(--accent)' : 'var(--text-faint)' }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
              {running && (
                <span
                  data-testid="side-tab-running"
                  aria-label={t('s22a.sideTasks.running')}
                  style={{ width: 6, height: 6, borderRadius: 9999, background: 'var(--accent)', flexShrink: 0 }}
                />
              )}
              {expired && (
                <span
                  data-testid="side-tab-expired"
                  style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: 'var(--danger-dim)', color: 'var(--danger-soft)', flexShrink: 0 }}
                >
                  {t('s22a.sideTasks.expired')}
                </span>
              )}
            </button>
            <button
              type="button"
              data-testid={`side-tab-close-${tab.id}`}
              aria-label={`${t('s22a.sideTasks.closeTabTitle')} ${label}`}
              title={t('s22a.sideTasks.closeTabTitle')}
              onClick={() => onClose(tab)}
              style={{
                width: 20,
                height: 20,
                marginRight: 4,
                borderRadius: 6,
                display: 'grid',
                placeItems: 'center',
                color: 'var(--text-muted)',
                flexShrink: 0,
              }}
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        data-testid="side-tab-add"
        aria-label={t('s22a.sideTasks.addTab')}
        title={canAdd ? `${t('s22a.sideTasks.openSide')} — ${t('s22a.sideTasks.openSideHint')}` : t('s22a.sideTasks.limitReached')}
        disabled={!canAdd}
        onClick={() => {
          if (canAdd) onAdd();
        }}
        style={{
          width: 24,
          height: 24,
          marginLeft: 2,
          borderRadius: 6,
          display: 'grid',
          placeItems: 'center',
          color: canAdd ? 'var(--text-secondary)' : 'var(--text-faint)',
          border: '1px solid var(--border-subtle)',
          opacity: canAdd ? 1 : 0.5,
          cursor: canAdd ? 'pointer' : 'not-allowed',
          flexShrink: 0,
        }}
      >
        <Plus size={13} />
      </button>
    </div>
  );
};
