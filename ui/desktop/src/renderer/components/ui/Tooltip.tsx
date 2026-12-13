import React, { useEffect, useId, useRef, useState } from 'react';

export interface TooltipProps {
  content: string;
  children: React.ReactElement;
  delayMs?: number;
  placement?: 'top' | 'bottom';
}

/** Accessible hover/focus tooltip with a 400ms show delay, closed cleanly on leave, blur, or Escape. */
export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  delayMs = 400,
  placement = 'top',
}) => {
  const [open, setOpen] = useState(false);
  const timerRef = useRef<number | null>(null);
  const tooltipId = useId();

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const scheduleOpen = () => {
    if (!content) return;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      setOpen(true);
      timerRef.current = null;
    }, delayMs);
  };

  const hide = () => {
    clearTimer();
    setOpen(false);
  };

  useEffect(() => clearTimer, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <span
      className="qv-tooltip-wrap"
      aria-describedby={open ? tooltipId : undefined}
      onMouseEnter={scheduleOpen}
      onMouseLeave={hide}
      onFocus={scheduleOpen}
      onBlur={hide}
    >
      {children}
      {open && content && (
        <span
          id={tooltipId}
          role="tooltip"
          data-testid="ui-tooltip"
          data-placement={placement}
          className="qv-tooltip-bubble"
        >
          {content}
        </span>
      )}
    </span>
  );
};
