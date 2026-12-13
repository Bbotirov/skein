import type { TranscriptMessage } from './chat';

export type SessionBudgetMode = 'soft' | 'hard';
export type SessionBudgetLevel = 'ok' | 'warn' | 'exceeded';
export type SessionBudgetField = 'turns' | 'minutes' | 'tokens';

export interface SessionBudgetConfig {
  maxTurns?: number;
  maxMinutes?: number;
  maxTokens?: number;
  mode: SessionBudgetMode;
  startedAt?: number;
}

export interface SessionBudgetUsage {
  turns: number;
  elapsedMinutes: number;
  totalTokens: number;
}

export interface SessionBudgetStatus {
  level: SessionBudgetLevel;
  ratios: {
    turns: number;
    minutes: number;
    tokens: number;
  };
  maxRatio: number;
  breachedFields: SessionBudgetField[];
}

export function hasActiveBudgetLimits(config?: SessionBudgetConfig | null): boolean {
  if (!config) return false;
  return Boolean(
    (typeof config.maxTurns === 'number' && config.maxTurns > 0) ||
      (typeof config.maxMinutes === 'number' && config.maxMinutes > 0) ||
      (typeof config.maxTokens === 'number' && config.maxTokens > 0),
  );
}

export function computeSessionBudgetUsage(
  messages: readonly TranscriptMessage[],
  startedAt?: number,
  nowMs = Date.now(),
): SessionBudgetUsage {
  let turns = 0;
  let totalTokens = 0;
  for (const m of messages) {
    if (m.role === 'user' && !m.isSidechain) {
      turns += 1;
    }
    if (m.usage) {
      totalTokens += (m.usage.inputTokens || 0) + (m.usage.outputTokens || 0);
    }
  }
  const baseStart = typeof startedAt === 'number' && startedAt > 0 ? startedAt : nowMs;
  const elapsedMinutes = Math.max(0, (nowMs - baseStart) / 60000);
  return { turns, elapsedMinutes, totalTokens };
}

export function evaluateSessionBudget(
  config: SessionBudgetConfig,
  usage: SessionBudgetUsage,
): SessionBudgetStatus {
  const turnsRatio =
    typeof config.maxTurns === 'number' && config.maxTurns > 0
      ? usage.turns / config.maxTurns
      : 0;
  const minutesRatio =
    typeof config.maxMinutes === 'number' && config.maxMinutes > 0
      ? usage.elapsedMinutes / config.maxMinutes
      : 0;
  const tokensRatio =
    typeof config.maxTokens === 'number' && config.maxTokens > 0
      ? usage.totalTokens / config.maxTokens
      : 0;

  const ratios = {
    turns: turnsRatio,
    minutes: minutesRatio,
    tokens: tokensRatio,
  };
  const breachedFields: SessionBudgetField[] = [];
  if (turnsRatio >= 1) breachedFields.push('turns');
  if (minutesRatio >= 1) breachedFields.push('minutes');
  if (tokensRatio >= 1) breachedFields.push('tokens');

  const maxRatio = Math.max(turnsRatio, minutesRatio, tokensRatio);
  const level: SessionBudgetLevel =
    maxRatio >= 1 ? 'exceeded' : maxRatio >= 0.8 ? 'warn' : 'ok';

  return { level, ratios, maxRatio, breachedFields };
}
