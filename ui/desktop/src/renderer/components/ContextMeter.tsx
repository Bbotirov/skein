import React from 'react';
import { ArrowDown } from 'lucide-react';

export interface ContextMeterProps {
  percent: number;
  showScrollButton?: boolean;
  onScrollToBottom?: () => void;
}

export const ContextMeter: React.FC<ContextMeterProps> = ({
  percent,
  showScrollButton = false,
  onScrollToBottom,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }} aria-label={`Context usage ${clamped}%`}>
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
