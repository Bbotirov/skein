import React, { useRef } from 'react';

interface ResizeHandleProps {
  /** `end`: dragging right or down grows the value; `start`: dragging left or up does. */
  grows: 'start' | 'end';
  axis: 'x' | 'y';
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  className: string;
  onChange: (value: number) => void;
  'data-testid'?: string;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Separator that resizes a panel by dragging or from the keyboard. */
export function ResizeHandle({ grows, axis, value, min, max, step, label, className, onChange, ...rest }: ResizeHandleProps) {
  const drag = useRef<{ from: number; value: number } | null>(null);
  const position = (e: React.PointerEvent) => (axis === 'x' ? e.clientX : e.clientY);
  const direction = grows === 'end' ? 1 : -1;
  const [decreaseKey, increaseKey] = axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
  const stop = () => {
    drag.current = null;
  };

  return (
    <div
      {...rest}
      role="separator"
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      title={label}
      className={className}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        // Captured, so an iframe or web page under the pointer cannot swallow the drag or its end.
        e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = { from: position(e), value };
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        onChange(clamp(drag.current.value + direction * (position(e) - drag.current.from), min, max));
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onKeyDown={(e) => {
        const next =
          e.key === decreaseKey
            ? value - direction * step
            : e.key === increaseKey
              ? value + direction * step
              : e.key === 'Home'
                ? min
                : e.key === 'End'
                  ? max
                  : null;
        if (next === null) return;
        e.preventDefault();
        onChange(clamp(next, min, max));
      }}
    />
  );
}
