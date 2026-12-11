/**
 * Per-task goal (S16-4 block B). The goal text goes into the session as a system note on every turn;
 * the optional limit counts finished turns or the tokens Goose reports in each `session/prompt` response.
 * Goose only reports token totals when a turn ends, so the limit is enforced at turn boundaries:
 * the turn that crosses it finishes, then the goal is "limit reached" and new turns are refused.
 */

export type GoalLimitKind = 'turns' | 'tokens';

export interface GoalLimit {
  kind: GoalLimitKind;
  value: number;
}

export interface TaskGoal {
  sessionId: string;
  text: string;
  limit?: GoalLimit;
  turnsUsed: number;
  tokensUsed: number;
  status: 'active' | 'limit_reached';
  createdAt: string;
  updatedAt: string;
}

export interface GoalInput {
  text: string;
  limit?: GoalLimit | null;
}

export const GOAL_TEXT_MAX = 2000;

export function validateGoalInput(input: GoalInput): { ok: true; value: GoalInput } | { ok: false; error: string } {
  const text = (input.text ?? '').trim();
  if (!text) return { ok: false, error: 'Goal text is empty' };
  if (text.length > GOAL_TEXT_MAX) return { ok: false, error: `Goal text is longer than ${GOAL_TEXT_MAX} characters` };
  const limit = input.limit ?? null;
  if (limit) {
    if (limit.kind !== 'turns' && limit.kind !== 'tokens') return { ok: false, error: 'Unknown limit kind' };
    if (!Number.isFinite(limit.value) || !Number.isInteger(limit.value) || limit.value < 1) {
      return { ok: false, error: 'Limit must be a whole number ≥ 1' };
    }
  }
  return { ok: true, value: { text, limit: limit ? { kind: limit.kind, value: limit.value } : null } };
}

export function createGoal(sessionId: string, input: GoalInput, now = new Date()): TaskGoal {
  const iso = now.toISOString();
  const goal: TaskGoal = {
    sessionId,
    text: input.text.trim(),
    turnsUsed: 0,
    tokensUsed: 0,
    status: 'active',
    createdAt: iso,
    updatedAt: iso,
  };
  if (input.limit) goal.limit = { ...input.limit };
  return { ...goal, status: limitReached(goal) ? 'limit_reached' : 'active' };
}

/** Editing keeps the progress; a raised limit re-opens a goal that had reached it. */
export function updateGoal(prev: TaskGoal, input: GoalInput, now = new Date()): TaskGoal {
  const next: TaskGoal = { ...prev, text: input.text.trim(), updatedAt: now.toISOString() };
  if (input.limit) next.limit = { ...input.limit };
  else delete next.limit;
  return { ...next, status: limitReached(next) ? 'limit_reached' : 'active' };
}

export function goalUsed(goal: TaskGoal): number {
  return goal.limit?.kind === 'tokens' ? goal.tokensUsed : goal.turnsUsed;
}

export function limitReached(goal: TaskGoal): boolean {
  return Boolean(goal.limit && goalUsed(goal) >= goal.limit.value);
}

/** Adds one finished turn and its reported tokens. */
export function applyTurnToGoal(
  goal: TaskGoal,
  turn: { inputTokens: number; outputTokens: number },
  now = new Date(),
): { goal: TaskGoal; reachedNow: boolean } {
  const tokens = Math.max(0, Math.round(turn.inputTokens || 0)) + Math.max(0, Math.round(turn.outputTokens || 0));
  const next: TaskGoal = {
    ...goal,
    turnsUsed: goal.turnsUsed + 1,
    tokensUsed: goal.tokensUsed + tokens,
    updatedAt: now.toISOString(),
  };
  const reached = limitReached(next);
  return { goal: { ...next, status: reached ? 'limit_reached' : 'active' }, reachedNow: reached && goal.status !== 'limit_reached' };
}

export function formatGoalProgress(goal: TaskGoal): string {
  if (!goal.limit) return goal.turnsUsed === 1 ? '1 turn' : `${goal.turnsUsed} turns`;
  const unit = goal.limit.kind === 'tokens' ? 'tokens' : 'turns';
  return `${goalUsed(goal).toLocaleString('en-US')}/${goal.limit.value.toLocaleString('en-US')} ${unit}`;
}

export function goalSystemNote(goal: TaskGoal): string {
  const lines = ['Task goal set by the user (keep working toward it, say when it is done):', goal.text];
  if (goal.limit) lines.push(`Budget: ${formatGoalProgress(goal)} used so far. Finish within it.`);
  return lines.join('\n');
}

export function parseGoalsFile(raw: string): Record<string, TaskGoal> {
  try {
    const data = JSON.parse(raw) as { goals?: Record<string, TaskGoal> };
    const out: Record<string, TaskGoal> = {};
    for (const [id, g] of Object.entries(data?.goals ?? {})) {
      if (!g || typeof g.text !== 'string' || !g.text.trim()) continue;
      const goal: TaskGoal = {
        sessionId: id,
        text: g.text,
        turnsUsed: Number.isFinite(g.turnsUsed) ? g.turnsUsed : 0,
        tokensUsed: Number.isFinite(g.tokensUsed) ? g.tokensUsed : 0,
        status: 'active',
        createdAt: typeof g.createdAt === 'string' ? g.createdAt : new Date(0).toISOString(),
        updatedAt: typeof g.updatedAt === 'string' ? g.updatedAt : new Date(0).toISOString(),
      };
      if (g.limit && (g.limit.kind === 'turns' || g.limit.kind === 'tokens') && g.limit.value >= 1) {
        goal.limit = { kind: g.limit.kind, value: Math.floor(g.limit.value) };
      }
      out[id] = { ...goal, status: limitReached(goal) ? 'limit_reached' : 'active' };
    }
    return out;
  } catch {
    return {};
  }
}

export function serializeGoals(goals: Record<string, TaskGoal>): string {
  return `${JSON.stringify({ version: 1, goals }, null, 2)}\n`;
}
