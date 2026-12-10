import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Loader2,
  ListChecks,
} from 'lucide-react';
import { useSessionStore } from '../store/sessionStore';
import type { TodoItem } from '../../shared/tools';

const EMPTY_TODOS: TodoItem[] = [];

export interface TodoPlanPanelProps {
  taskId: string;
}

export const TodoPlanPanel: React.FC<TodoPlanPanelProps> = ({ taskId }) => {
  const { t } = useTranslation();
  const todos = useSessionStore((s) => s.todosByTask[taskId] ?? EMPTY_TODOS);
  const [expanded, setExpanded] = useState(true);

  if (todos.length === 0) return null;

  const doneCount = todos.filter((item) => item.status === 'completed').length;

  return (
    <div
      data-testid="chat-todo-panel"
      style={{
        marginBottom: 8,
        borderRadius: 12,
        background: 'var(--bg-elevated)',
        border: '1px solid var(--border-subtle)',
        padding: '8px 12px',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      <button
        type="button"
        data-testid="chat-todo-toggle"
        onClick={() => setExpanded((prev) => !prev)}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          width: '100%',
          color: 'var(--text-primary)',
          fontSize: 12.5,
          fontWeight: 600,
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <ListChecks size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <span>{t('dock.planTitle')}</span>
          <span
            data-testid="chat-todo-progress"
            style={{
              fontSize: 11,
              fontWeight: 500,
              padding: '1px 7px',
              borderRadius: 9999,
              background: 'var(--bg-raised)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            {doneCount} / {todos.length}
          </span>
        </span>
        {expanded ? (
          <ChevronDown size={14} style={{ color: 'var(--text-muted)' }} />
        ) : (
          <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
        )}
      </button>

      {expanded && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            maxHeight: 168,
            overflowY: 'auto',
          }}
        >
          {todos.map((item, idx) => (
            <div
              key={item.id || `todo-${idx}`}
              data-testid={`todo-item-${idx}`}
              data-status={item.status}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '4px 8px',
                borderRadius: 8,
                background: 'var(--bg-raised)',
                fontSize: 12,
                color:
                  item.status === 'completed'
                    ? 'var(--text-muted)'
                    : item.status === 'in_progress'
                      ? 'var(--text-primary)'
                      : 'var(--text-secondary)',
                textDecoration: item.status === 'completed' ? 'line-through' : 'none',
              }}
            >
              {item.status === 'completed' ? (
                <CheckCircle2 size={13} style={{ color: 'var(--ok)', flexShrink: 0 }} />
              ) : item.status === 'in_progress' ? (
                <Loader2 size={13} className="qv-spin" style={{ color: 'var(--accent)', flexShrink: 0 }} />
              ) : (
                <Circle size={13} style={{ color: 'var(--text-faint)', flexShrink: 0 }} />
              )}
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {item.content}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
