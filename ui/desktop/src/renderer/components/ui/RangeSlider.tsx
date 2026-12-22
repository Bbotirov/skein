import { useEffect, useRef, useState } from 'react';

interface RangeSliderProps {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  /** Shown next to the slider and read out by screen readers. */
  format: (value: number) => string;
  readoutClassName: string;
  onCommit: (value: number) => void;
  'data-testid'?: string;
}

const COMMIT_DELAY_MS = 150;

/** Slider that follows the pointer at once and saves only when the value settles. */
export function RangeSlider({ value, min, max, step, label, format, readoutClassName, onCommit, ...rest }: RangeSliderProps) {
  const [draft, setDraft] = useState<number | null>(null);
  const pending = useRef<{ value: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const commit = useRef(onCommit);
  useEffect(() => {
    commit.current = onCommit;
  }, [onCommit]);

  const flush = () => {
    if (!pending.current) return;
    clearTimeout(pending.current.timer);
    const next = pending.current.value;
    pending.current = null;
    commit.current(next);
  };
  useEffect(() => flush, []);
  useEffect(() => {
    if (!pending.current) setDraft(null);
  }, [value]);

  const shown = draft ?? value;
  const percent = ((shown - min) / (max - min)) * 100;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <span className={readoutClassName}>{format(shown)}</span>
      <input
        {...rest}
        type="range"
        min={min}
        max={max}
        step={step}
        value={shown}
        aria-label={label}
        aria-valuetext={format(shown)}
        className="qv-range-hollow"
        style={{
          width: 140,
          background: `linear-gradient(to right, var(--accent) ${percent}%, var(--border-default) ${percent}%)`,
        }}
        onChange={(e) => {
          const next = Number(e.target.value);
          setDraft(next);
          if (pending.current) clearTimeout(pending.current.timer);
          pending.current = { value: next, timer: setTimeout(flush, COMMIT_DELAY_MS) };
        }}
        onBlur={flush}
      />
    </div>
  );
}
