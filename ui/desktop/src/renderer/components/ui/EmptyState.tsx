import React from 'react';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  compact?: boolean;
  testId?: string;
}

/** Unified accessible empty state block rendered across panels and lists using design tokens. */
export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  compact = false,
  testId = 'ui-empty-state',
}) => (
  <div className="qv-empty-state" data-testid={testId} data-compact={compact || undefined}>
    {icon && (
      <div className="qv-empty-state-icon" aria-hidden="true">
        {icon}
      </div>
    )}
    <div className="qv-empty-state-title">{title}</div>
    {description && <div className="qv-empty-state-desc">{description}</div>}
    {action && <div className="qv-empty-state-action">{action}</div>}
  </div>
);
