import React from 'react';

export interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  rounded?: boolean;
  lines?: number;
  className?: string;
}

/** Loading placeholder with subtle shimmer respecting prefers-reduced-motion. */
export const Skeleton: React.FC<SkeletonProps> = ({
  width = '100%',
  height = 14,
  rounded = false,
  lines = 1,
  className = '',
}) => {
  const count = Math.max(1, Math.min(12, Math.round(lines)));
  if (count === 1) {
    return (
      <span
        aria-hidden="true"
        data-testid="ui-skeleton"
        className={`qv-skeleton ${rounded ? 'qv-skeleton-round' : ''} ${className}`.trim()}
        style={{ width, height }}
      />
    );
  }
  return (
    <span className={`qv-skeleton-stack ${className}`.trim()} aria-hidden="true" data-testid="ui-skeleton">
      {Array.from({ length: count }, (_, idx) => (
        <span
          key={idx}
          className={`qv-skeleton ${rounded ? 'qv-skeleton-round' : ''}`.trim()}
          style={{
            width: idx === count - 1 ? '72%' : width,
            height,
          }}
        />
      ))}
    </span>
  );
};
