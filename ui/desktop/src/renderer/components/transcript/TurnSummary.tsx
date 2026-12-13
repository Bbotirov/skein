import React from 'react';
import { useTranslation } from 'react-i18next';
import type { TranscriptMessage } from '../../../shared/chat';

export interface ComputedTurnSummary {
  inputTokens?: number;
  outputTokens?: number;
  ttfbMs?: number;
  toolDurationMs: number;
  toolCount: number;
  retryCount: number;
}

/** Computes per-turn observability metrics (tokens, TTFB, total tool time, retries). */
export function computeTurnSummary(msg: TranscriptMessage): ComputedTurnSummary {
  let toolDurationMs = 0;
  let toolCount = 0;
  for (const block of msg.blocks) {
    if (block.type !== 'tool_group') continue;
    for (const tool of block.tools) {
      toolCount += 1;
      if (typeof tool.durationMs === 'number' && Number.isFinite(tool.durationMs) && tool.durationMs > 0) {
        toolDurationMs += Math.round(tool.durationMs);
      }
    }
  }
  const m = msg.metrics;
  const ttfbMs =
    m && typeof m.startedAt === 'number' && typeof m.firstTokenAt === 'number' && m.firstTokenAt >= m.startedAt
      ? Math.round(m.firstTokenAt - m.startedAt)
      : undefined;

  return {
    inputTokens: msg.usage?.inputTokens,
    outputTokens: msg.usage?.outputTokens,
    ttfbMs,
    toolDurationMs,
    toolCount,
    retryCount: m?.retryCount ?? 0,
  };
}

export const TurnSummary: React.FC<{ message: TranscriptMessage }> = ({ message }) => {
  const { t, i18n } = useTranslation();
  if (message.role !== 'assistant' || message.status === 'streaming') return null;

  const s = computeTurnSummary(message);
  const locale = i18n.language === 'ru' ? 'ru-RU' : 'en-US';
  const parts: string[] = [];
  if (typeof s.inputTokens === 'number' && typeof s.outputTokens === 'number' && (s.inputTokens > 0 || s.outputTokens > 0)) {
    parts.push(
      t('transcript.turnSummaryTokens', {
        in: s.inputTokens.toLocaleString(locale),
        out: s.outputTokens.toLocaleString(locale),
      }),
    );
  }
  if (typeof s.ttfbMs === 'number') {
    parts.push(t('transcript.turnSummaryTtfb', { ms: s.ttfbMs.toLocaleString(locale) }));
  }
  if (s.toolDurationMs > 0) {
    parts.push(t('transcript.turnSummaryTools', { ms: s.toolDurationMs.toLocaleString(locale) }));
  }
  if (s.retryCount > 0) {
    parts.push(t('transcript.turnSummaryRetries', { count: s.retryCount }));
  }
  const actualModelId = message.metrics?.modelId;
  if (parts.length === 0 && !actualModelId) return null;

  return (
    <div
      data-testid="turn-summary"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 8,
        fontSize: 11.5,
        color: 'var(--text-faint)',
        paddingTop: 2,
      }}
    >
      {actualModelId && (
        <span className="qv-turn-model-actual" data-testid="actual-model-indicator">
          {t('s26.fallback.actualModel', { model: actualModelId })}
        </span>
      )}
      {actualModelId && parts.length > 0 && <span aria-hidden="true">·</span>}
      {parts.map((part, idx) => (
        <React.Fragment key={idx}>
          {idx > 0 && <span aria-hidden="true">·</span>}
          <span>{part}</span>
        </React.Fragment>
      ))}
    </div>
  );
};
