import React, { createContext, useContext } from 'react';

/** Id of the visible title of the row a toggle sits in, so the switch has an accessible name. */
export const ToggleLabelContext = createContext<string | undefined>(undefined);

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
  const labelledBy = useContext(ToggleLabelContext);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabel ? undefined : labelledBy}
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
