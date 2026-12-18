import React from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDown } from 'lucide-react';

export interface ContextMeterProps {
  percent: number;
  showScrollButton?: boolean;
  onScrollToBottom?: () => void;
  /** Opens the Context window popover. */
  onOpen?: () => void;
  isOpen?: boolean;
}

export const ContextMeter: React.FC<ContextMeterProps> = ({
  percent,
  showScrollButton = false,
  onScrollToBottom,
  onOpen,
  isOpen = false,
}) => {
  const { t } = useTranslation();
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const usageLabel = t('s28.context.usageAria', { percent: clamped });

  return (
    <div className="context-meter-wrap">
      <button
        type="button"
        className="context-meter-btn"
        data-testid="context-meter"
        data-percent={clamped}
        data-open={isOpen ? 'true' : undefined}
        aria-label={usageLabel}
        aria-expanded={isOpen}
        title={usageLabel}
        disabled={!onOpen}
        onClick={onOpen}
      >
        <span className="context-meter-track" aria-hidden="true">
          <span className="context-meter-fill" style={{ width: `${clamped}%` }} />
        </span>
        <span className="context-meter-value">{clamped}%</span>
      </button>
      {showScrollButton && onScrollToBottom && (
        <button
          type="button"
          className="titlebar-icon-btn context-scroll-btn"
          aria-label={t('s28.context.scrollBottom')}
          title={t('s28.context.scrollBottom')}
          onClick={onScrollToBottom}
        >
          <ArrowDown size={12} aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
