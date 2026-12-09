import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useSettingsStore } from '../../store/settingsStore';

export interface ThinkingIndicatorProps {
  phrase?: string;
  text?: string;
  active: boolean;
}

export const ThinkingIndicator: React.FC<ThinkingIndicatorProps> = ({
  phrase,
  text,
  active,
}) => {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const animation = useSettingsStore((s) => s.settings.taskRuntime.thinkingStatus.animation);

  const label = phrase || t('transcript.thinking');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <button
        type="button"
        onClick={() => text && setExpanded((v) => !v)}
        data-thinking-animation={animation}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          width: 'fit-content',
          color: 'var(--text-muted)',
          fontSize: 13,
        }}
      >
        {animation === 'matrix' && (
          <span
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 3px)',
              gap: 2,
            }}
          >
            {Array.from({ length: 9 }).map((_, idx) => (
              <span
                key={idx}
                className={active ? 'matrix-dot' : undefined}
                style={{
                  width: 3,
                  height: 3,
                  borderRadius: 1,
                  background: 'var(--text-muted)',
                  opacity: active ? undefined : 0.45,
                  animationDelay: active ? `${(idx % 5) * 140}ms` : undefined,
                }}
              />
            ))}
          </span>
        )}

        {animation === 'dots' && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            {[0, 1, 2].map((idx) => (
              <span
                key={idx}
                className={active ? 'matrix-dot' : undefined}
                style={{
                  width: 4,
                  height: 4,
                  borderRadius: 9999,
                  background: 'var(--accent)',
                  opacity: active ? undefined : 0.45,
                  animationDelay: active ? `${idx * 180}ms` : undefined,
                }}
              />
            ))}
          </span>
        )}

        {animation === 'pulse' && (
          <span
            className={active ? 'matrix-dot' : undefined}
            style={{
              width: 9,
              height: 9,
              borderRadius: 9999,
              border: '2px solid var(--accent)',
              background: 'rgba(230, 206, 106, 0.25)',
              opacity: active ? undefined : 0.45,
            }}
          />
        )}

        <span>{label}</span>

        {text && (expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />)}
      </button>

      {expanded && text && (
        <div
          style={{
            marginLeft: 18,
            padding: '6px 10px',
            borderLeft: '2px solid var(--border-subtle)',
            fontSize: 12,
            color: 'var(--text-muted)',
            whiteSpace: 'pre-wrap',
          }}
        >
          {text}
        </div>
      )}
    </div>
  );
};
