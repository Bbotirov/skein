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
  /** S24-K: after each finished turn Skein sends the next one until done, blocked or a limit. */
  autoContinue?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GoalInput {
  text: string;
  limit?: GoalLimit | null;
  autoContinue?: boolean;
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
  return {
    ok: true,
    value: {
      text,
      limit: limit ? { kind: limit.kind, value: limit.value } : null,
      ...(input.autoContinue ? { autoContinue: true } : {}),
    },
  };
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
  if (input.autoContinue) goal.autoContinue = true;
  return { ...goal, status: limitReached(goal) ? 'limit_reached' : 'active' };
}

/** Editing keeps the progress; a raised limit re-opens a goal that had reached it. */
export function updateGoal(prev: TaskGoal, input: GoalInput, now = new Date()): TaskGoal {
  const next: TaskGoal = { ...prev, text: input.text.trim(), updatedAt: now.toISOString() };
  if (input.limit) next.limit = { ...input.limit };
  else delete next.limit;
  if (input.autoContinue) next.autoContinue = true;
  else delete next.autoContinue;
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
  if (goal.autoContinue) {
    lines.push(
      `You run in goal mode: after each reply you get another turn. When the goal is fully achieved, end the reply with the line ${GOAL_DONE_MARKER}. If you cannot go on without the user, end it with ${GOAL_BLOCKED_MARKER} and say what you need.`,
    );
  }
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
      if (g.autoContinue === true) goal.autoContinue = true;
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

export const GOAL_DONE_MARKER = '[goal: done]';
export const GOAL_BLOCKED_MARKER = '[goal: blocked]';
export const GOAL_CONTINUE_PROMPT = 'Continue working toward the task goal. Pick the next step yourself.';
/** Hard ceiling for automatic turns in one run of the loop, whatever the setting says. */
export const GOAL_AUTO_TURNS_CEILING = 100;

export type GoalLoopState = 'continue' | 'done' | 'blocked' | 'limit' | 'max' | 'stopped' | 'error';

export interface GoalLoopEvent {
  state: GoalLoopState;
  autoTurn: number;
  maxAuto: number;
}

/**
 * S24-K goal loop: what happens after a finished turn. Continues only while the goal is active,
 * the reply carries neither marker and the automatic-turn budget is not spent.
 */
export function decideGoalLoop(
  goal: TaskGoal | null | undefined,
  turn: { text: string; outcome: 'done' | 'aborted' | 'error'; autoTurns: number; maxAuto: number },
): GoalLoopState | null {
  if (!goal?.autoContinue) return null;
  if (turn.outcome === 'aborted') return 'stopped';
  if (turn.outcome === 'error') return 'error';
  const text = turn.text.toLowerCase();
  if (/\[goal:\s*done\]/.test(text)) return 'done';
  if (/\[goal:\s*blocked\]/.test(text)) return 'blocked';
  if (goal.status === 'limit_reached') return 'limit';
  const max = Math.min(Math.max(1, Math.floor(turn.maxAuto) || 1), GOAL_AUTO_TURNS_CEILING);
  if (turn.autoTurns >= max) return 'max';
  return 'continue';
}
