import React from 'react';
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
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
      <button
        type="button"
        data-testid="context-meter"
        data-percent={clamped}
        aria-label={`Context usage ${clamped}%`}
        aria-expanded={isOpen}
        title={`Context usage ${clamped}%`}
        disabled={!onOpen}
        onClick={onOpen}
        style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 4px', borderRadius: 6, background: isOpen ? 'var(--bg-active)' : 'transparent', cursor: onOpen ? 'pointer' : 'default' }}
      >
      <div
        style={{
          width: 56,
          height: 5,
          borderRadius: 2,
          overflow: 'hidden',
          position: 'relative',
          backgroundImage:
            'repeating-linear-gradient(-45deg, rgba(137, 135, 122, 0.28) 0 2px, transparent 2px 4px)',
          backgroundColor: 'var(--bg-raised)',
        }}
      >
        <div
          style={{
            width: `${clamped}%`,
            height: '100%',
            background: 'var(--accent)',
            transition: 'width 160ms ease-out',
          }}
        />
      </div>
      <span style={{ fontSize: 11.5, color: 'var(--text-muted)', minWidth: 28, textAlign: 'right' }}>
        {clamped}%
      </span>
      </button>
      {showScrollButton && onScrollToBottom && (
        <button
          type="button"
          className="titlebar-icon-btn"
          style={{ width: 20, height: 20 }}
          aria-label="Scroll to bottom"
          title="Scroll to bottom"
          onClick={onScrollToBottom}
        >
          <ArrowDown size={12} />
        </button>
      )}
    </div>
  );
};
