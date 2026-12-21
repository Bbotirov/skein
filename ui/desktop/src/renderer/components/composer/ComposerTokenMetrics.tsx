import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TranscriptMessage } from '../../../shared/chat';
import {
  computeTaskTokenMetrics,
  formatTokenCount,
  formatTokPerSec,
} from '../../../shared/tokenSpeed';

export interface ComposerTokenMetricsProps {
  messages: readonly TranscriptMessage[];
  isStreaming: boolean;
}

const itemClass = (value: number | null): string => (value ? 'composer-token-item' : 'sr-only');

export const ComposerTokenMetrics: React.FC<ComposerTokenMetricsProps> = ({
  messages,
  isStreaming,
}) => {
  const { t } = useTranslation();
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!isStreaming) return;
    setNow(Date.now());
    const id = window.setInterval(() => {
      setNow(Date.now());
    }, 250);
    return () => window.clearInterval(id);
  }, [isStreaming]);

  const metrics = computeTaskTokenMetrics(messages, isStreaming ? now : Date.now());
  const inText = formatTokPerSec(metrics.inputTokPerSec);
  const outText = formatTokPerSec(metrics.outputTokPerSec);
  const totalOutText = formatTokenCount(metrics.totalOutputTokens);
  const tokUnit = t('composer.tokenMetrics.tokPerSec');
  const outUnit = t('composer.tokenMetrics.outUnit');

  const tooltipLines = [
    `${t('composer.tokenMetrics.inputSpeed')}: ${inText} ${tokUnit} (${t('composer.tokenMetrics.lastTurn')}: ${formatTokenCount(metrics.lastTurnInputTokens)})`,
    `${t('composer.tokenMetrics.outputSpeed')}: ${outText} ${tokUnit} (${t('composer.tokenMetrics.lastTurn')}: ${formatTokenCount(metrics.lastTurnOutputTokens)})`,
    `${t('composer.tokenMetrics.outputTotal')}: ${totalOutText} (${t('composer.tokenMetrics.turns', { count: metrics.measuredTurns })})`,
    t('composer.tokenMetrics.resetsPerTask'),
  ];

  return (
    <span
      className="composer-token-metrics"
      data-testid="composer-token-metrics"
      data-streaming={metrics.isStreaming ? 'true' : 'false'}
      tabIndex={0}
      role="status"
      aria-label={t('composer.tokenMetrics.ariaLabel')}
      title={tooltipLines.join('\n')}
    >
      <span className={itemClass(metrics.inputTokPerSec)}>
      <span className="composer-token-sep" aria-hidden="true">·</span>
      <span
        className="composer-token-metric"
        data-testid="token-speed-in"
        data-value={metrics.inputTokPerSec !== null ? metrics.inputTokPerSec.toFixed(2) : '0'}
      >
        <span aria-hidden="true">↓</span>
        <span className="composer-token-num">{inText}</span>
        <span>{tokUnit}</span>
      </span>
      </span>
      <span className={itemClass(metrics.outputTokPerSec)}>
      <span className="composer-token-sep" aria-hidden="true">·</span>
      <span
        className="composer-token-metric"
        data-testid="token-speed-out"
        data-value={metrics.outputTokPerSec !== null ? metrics.outputTokPerSec.toFixed(2) : '0'}
      >
        <span aria-hidden="true">↑</span>
        <span className="composer-token-num">{outText}</span>
        <span>{tokUnit}</span>
      </span>
      </span>
      <span className={itemClass(metrics.totalOutputTokens)}>
      <span className="composer-token-sep" aria-hidden="true">·</span>
      <span
        className="composer-token-metric"
        data-testid="token-output-total"
        data-value={String(metrics.totalOutputTokens)}
      >
        <span className="composer-token-num">{totalOutText}</span>
        <span>{outUnit}</span>
      </span>
      </span>
    </span>
  );
};
