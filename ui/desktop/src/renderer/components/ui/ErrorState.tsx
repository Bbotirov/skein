import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export type ErrorStateVariant = 'load' | 'action' | 'save';

export interface ErrorStateProps {
  variant?: ErrorStateVariant;
  detail?: string;
  description?: string;
  onRetry?: () => void;
  retryLabel?: string;
  compact?: boolean;
  testId?: string;
  className?: string;
}

const TITLE_KEYS: Record<ErrorStateVariant, string> = {
  load: 's28.common.errorTitle',
  action: 's28.common.errorAction',
  save: 's28.common.errorSave',
};

/** S28 W2b: shared error state with separated load/action/save titles and a Retry action. */
export const ErrorState: React.FC<ErrorStateProps> = ({
  variant = 'load',
  detail,
  description,
  onRetry,
  retryLabel,
  compact = false,
  testId = 'ui-error-state',
  className = '',
}) => {
  const { t } = useTranslation();
  return (
    <div
      className={('qv-error-state ' + className).trim()}
      role="alert"
      data-compact={compact || undefined}
      data-variant={variant}
      data-testid={testId}
    >
      <div className="qv-error-state-icon" aria-hidden="true">
        <AlertTriangle size={compact ? 16 : 20} />
      </div>
      <div className="qv-error-state-title">{t(TITLE_KEYS[variant])}</div>
      {description && <div className="qv-error-state-desc">{description}</div>}
      {detail && <pre className="qv-error-state-detail selectable-text">{detail}</pre>}
      {onRetry && (
        <div className="qv-error-state-action">
          <button type="button" className="qv-btn" data-testid="ui-error-retry" onClick={onRetry}>
            <RotateCcw size={14} aria-hidden="true" />
            <span>{retryLabel ?? t('s28.common.retry')}</span>
          </button>
        </div>
      )}
    </div>
  );
};
