import React, { useId, useState } from 'react';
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
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();

  if (todos.length === 0) return null;

  const doneCount = todos.filter((item) => item.status === 'completed').length;
  const current = todos.find((item) => item.status === 'in_progress') ?? todos.find((item) => item.status !== 'completed');

  return (
    <div data-testid="chat-todo-panel" className="chat-todo-panel" data-expanded={expanded ? 'true' : 'false'}>
      <button
        type="button"
        className="chat-todo-toggle"
        data-testid="chat-todo-toggle"
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span className="chat-todo-label">
          <ListChecks size={14} className="chat-todo-icon" aria-hidden="true" />
          <span>{t('dock.planTitle')}</span>
          <span data-testid="chat-todo-progress" className="chat-todo-progress">
            {doneCount} / {todos.length}
          </span>
          {!expanded && current && <span className="chat-todo-current">{current.content}</span>}
        </span>
        {expanded ? (
          <ChevronDown size={14} className="chat-todo-chevron" aria-hidden="true" />
        ) : (
          <ChevronRight size={14} className="chat-todo-chevron" aria-hidden="true" />
        )}
      </button>

      <div id={bodyId} className="chat-todo-items" hidden={!expanded}>
        {todos.map((item, idx) => (
          <div
            key={item.id || `todo-${idx}`}
            data-testid={`todo-item-${idx}`}
            data-status={item.status}
            className="chat-todo-item"
          >
            {item.status === 'completed' ? (
              <CheckCircle2 size={13} className="chat-todo-item-icon" data-status="completed" aria-hidden="true" />
            ) : item.status === 'in_progress' ? (
              <Loader2 size={13} className="qv-spin chat-todo-item-icon" data-status="in_progress" aria-hidden="true" />
            ) : (
              <Circle size={13} className="chat-todo-item-icon" data-status="pending" aria-hidden="true" />
            )}
            <span className="chat-todo-item-text">{item.content}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
