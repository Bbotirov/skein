import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CONTEXT_WINDOW_PRESETS,
  DEFAULT_CONTEXT_WINDOW,
  autoCompactAt,
  checkContextWindowThousands,
  formatTokensShort,
} from '../../../shared/models';
import { Select } from '../ui/Select';

type Choice = 'auto' | 'custom' | `${number}`;

function initialChoice(tokens: number): Choice {
  if (tokens === DEFAULT_CONTEXT_WINDOW) return 'auto';
  return (CONTEXT_WINDOW_PRESETS as readonly number[]).includes(tokens) ? (String(tokens) as Choice) : 'custom';
}

type Props = {
  /** Current window in tokens. */
  value: number;
  /** New window in tokens, or null while the custom value is invalid. */
  onChange: (tokens: number | null) => void;
  testId: string;
  compact?: boolean;
};

/**
 * S20-I. Context window of a user-added model: Auto (128k), presets up to 1M, or Custom in
 * thousands of tokens (8–2000). The hint says where goose's auto-compaction (80%) kicks in.
 */
export const ContextWindowField: React.FC<Props> = ({ value, onChange, testId, compact }) => {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<Choice>(() => initialChoice(value));
  const [custom, setCustom] = useState(() => String(Math.round(value / 1000)));
  const customCheck = choice === 'custom' ? checkContextWindowThousands(custom) : null;
  const effective =
    choice === 'auto'
      ? DEFAULT_CONTEXT_WINDOW
      : choice === 'custom'
        ? customCheck?.ok
          ? customCheck.value
          : null
        : Number(choice);

  const pick = (next: Choice) => {
    setChoice(next);
    if (next === 'auto') onChange(DEFAULT_CONTEXT_WINDOW);
    else if (next === 'custom') {
      const c = checkContextWindowThousands(custom);
      onChange(c.ok ? c.value : null);
    } else onChange(Number(next));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }} data-testid={testId}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <Select
          className="qv-select"
          data-testid={`${testId}-select`}
          aria-label={t('settings.models.colContextWindow')}
          value={choice}
          onChange={(e) => pick(e.target.value as Choice)}
          style={{ height: compact ? 28 : 32, fontSize: 12.5, minWidth: compact ? 124 : 140 }}
        >
          <option value="auto">{t('settings.models.contextAuto')}</option>
          {CONTEXT_WINDOW_PRESETS.map((p) => (
            <option key={p} value={String(p)}>
              {formatTokensShort(p)}
            </option>
          ))}
          <option value="custom">{t('settings.models.contextCustom')}</option>
        </Select>
        {choice === 'custom' && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <input
              className="qv-input"
              data-testid={`${testId}-custom`}
              inputMode="numeric"
              aria-label={t('settings.models.contextCustomLabel')}
              aria-invalid={customCheck ? !customCheck.ok : undefined}
              value={custom}
              onChange={(e) => {
                setCustom(e.target.value);
                const c = checkContextWindowThousands(e.target.value);
                onChange(c.ok ? c.value : null);
              }}
              style={{ width: 72, height: compact ? 28 : 32, fontSize: 12.5 }}
            />
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>k</span>
          </span>
        )}
      </div>
      <div
        data-testid={`${testId}-hint`}
        style={{ fontSize: 11, maxWidth: compact ? 150 : undefined, color: customCheck && !customCheck.ok ? 'var(--danger-soft)' : 'var(--text-muted)' }}
      >
        {customCheck && !customCheck.ok
          ? t('settings.models.contextCustomError')
          : effective
            ? t('settings.models.autoCompactHint', { tokens: formatTokensShort(autoCompactAt(effective)) })
            : null}
      </div>
    </div>
  );
};
