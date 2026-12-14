import React from 'react';
import { Loader2 } from 'lucide-react';
import { Skeleton } from './Skeleton';

export interface LoadingStateProps {
  label: string;
  hint?: string;
  compact?: boolean;
  skeletonLines?: number;
  testId?: string;
  className?: string;
}

/** Shared loading indicator with spinner, optional slow-load hint, and optional skeleton lines. */
export const LoadingState: React.FC<LoadingStateProps> = ({
  label,
  hint,
  compact = false,
  skeletonLines = 0,
  testId,
  className = '',
}) => (
  <div
    className={`qv-loading-state ${compact ? 'qv-loading-state--compact' : ''} ${className}`.trim()}
    role="status"
    aria-live="polite"
    aria-busy="true"
    data-testid={testId}
  >
    <div className="qv-loading-row">
      <Loader2 size={compact ? 13 : 15} className="qv-loading-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
    {hint && <div className="qv-loading-hint">{hint}</div>}
    {skeletonLines > 0 && <Skeleton lines={skeletonLines} height={compact ? 10 : 13} />}
  </div>
);
