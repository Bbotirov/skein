import type { TranscriptMessage } from './chat';

export interface TaskTokenMetrics {
  inputTokPerSec: number | null;
  outputTokPerSec: number | null;
  totalOutputTokens: number;
  lastTurnInputTokens: number;
  lastTurnOutputTokens: number;
  measuredTurns: number;
  isStreaming: boolean;
}

const MIN_DURATION_MS = 50;

export function formatTokenCount(value: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(value) ? value : 0));
  return safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export function formatTokPerSec(tps: number | null): string {
  if (tps === null || !Number.isFinite(tps) || tps <= 0) return '0';
  if (tps < 10) return tps.toFixed(1);
  return formatTokenCount(Math.round(tps));
}

function sanitizeCount(n: number | undefined): number {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n);
}

export function computeTaskTokenMetrics(
  messages: readonly TranscriptMessage[],
  now = Date.now(),
): TaskTokenMetrics {
  let totalOutputTokens = 0;
  let measuredTurns = 0;
  let streamingTurn: TranscriptMessage | null = null;
  let lastUsageTurn: TranscriptMessage | null = null;

  for (const m of messages) {
    if (m.role !== 'assistant') continue;
    const inTok = sanitizeCount(m.usage?.inputTokens);
    const outTok = sanitizeCount(m.usage?.outputTokens);
    totalOutputTokens += outTok;
    if (inTok > 0 || outTok > 0) {
      measuredTurns += 1;
      lastUsageTurn = m;
    }
    if (m.status === 'streaming') {
      streamingTurn = m;
    }
  }

  const selectedTurn = streamingTurn ?? lastUsageTurn;
  if (!selectedTurn) {
    return {
      inputTokPerSec: null,
      outputTokPerSec: null,
      totalOutputTokens,
      lastTurnInputTokens: 0,
      lastTurnOutputTokens: 0,
      measuredTurns,
      isStreaming: false,
    };
  }

  const inTok = sanitizeCount(selectedTurn.usage?.inputTokens);
  const outTok = sanitizeCount(selectedTurn.usage?.outputTokens);
  const startedAt = selectedTurn.metrics?.startedAt;
  const firstTokenAt = selectedTurn.metrics?.firstTokenAt;
  const isTurnStreaming = selectedTurn.status === 'streaming';
  const endAt =
    selectedTurn.metrics?.finishedAt ?? (isTurnStreaming ? now : undefined);

  let inputTokPerSec: number | null = null;
  if (inTok > 0 && startedAt !== undefined) {
    let prefillMs = 0;
    if (firstTokenAt !== undefined && firstTokenAt > startedAt) {
      prefillMs = firstTokenAt - startedAt;
    } else if (endAt !== undefined && endAt > startedAt) {
      prefillMs = endAt - startedAt;
    } else if (!isTurnStreaming && endAt !== undefined) {
      prefillMs = MIN_DURATION_MS;
    }
    if (prefillMs > 0) {
      inputTokPerSec = inTok / (Math.max(MIN_DURATION_MS, prefillMs) / 1000);
    }
  }

  let outputTokPerSec: number | null = null;
  if (outTok > 0 && endAt !== undefined) {
    const genStart = firstTokenAt ?? startedAt;
    if (genStart !== undefined && endAt >= genStart) {
      outputTokPerSec = outTok / (Math.max(MIN_DURATION_MS, endAt - genStart) / 1000);
    }
  }

  return {
    inputTokPerSec,
    outputTokPerSec,
    totalOutputTokens,
    lastTurnInputTokens: inTok,
    lastTurnOutputTokens: outTok,
    measuredTurns,
    isStreaming: streamingTurn !== null,
  };
}
