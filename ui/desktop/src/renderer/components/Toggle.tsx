import React from 'react';

export interface ToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  testId?: string;
}

export const Toggle: React.FC<ToggleProps> = ({
  checked,
  onChange,
  disabled,
  ariaLabel,
  testId,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      data-testid={testId}
      disabled={disabled}
      className="qv-toggle"
      data-checked={checked}
      onClick={() => onChange(!checked)}
    >
      <span className="qv-toggle-thumb" />
    </button>
  );
};
