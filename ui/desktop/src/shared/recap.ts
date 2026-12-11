/** Right dock → Recap: a short "where this task stands" card refreshed after every turn. */
export interface TaskRecap {
  sessionId: string;
  /** ISO time of the turn end that produced this recap. */
  updatedAt: string;
  /** 2–4 short lines. */
  lines: string[];
  /** `model`: written by the active model; `heuristic`: built locally (model call failed or unavailable). */
  source: 'model' | 'heuristic';
}

export interface RecapTurnInput {
  userGoal: string;
  assistantText: string;
  changedFiles: string[];
  tools: string[];
  status: 'done' | 'error' | 'aborted';
}

/** Status boilerplate that says nothing about the task ("Turn finished", "see the transcript"). */
const RECAP_BOILERPLATE = /^(turn (finished|completed|ended)|done\.?$|finished\.?$|see the transcript|no changes?\.?$)|turn finished, see the transcript/i;

const RECAP_PRIORITY: Array<[RegExp, number]> = [
  [/^result:/i, 0],
  [/^changed \d+ file/i, 1],
  [/^last turn (ended|was)/i, 1],
  [/^goal:/i, 2],
  [/^tools:/i, 4],
];

/**
 * The 1–2 lines the Recap card shows: what is happening or was done. Boilerplate is dropped; heuristic
 * lines are ordered result → changes → goal, tool tallies only when nothing else is left. Model lines keep their order.
 */
export function recapSummaryLines(recap: Pick<TaskRecap, 'lines' | 'source'>, max = 2): string[] {
  const lines = recap.lines.map((l) => l.trim()).filter((l) => l && !RECAP_BOILERPLATE.test(l));
  if (recap.source === 'model') return lines.slice(0, max);
  const rank = (l: string) => RECAP_PRIORITY.find(([re]) => re.test(l))?.[1] ?? 3;
  const ranked = lines.map((l, i) => ({ l, i, r: rank(l) })).sort((a, b) => a.r - b.r || a.i - b.i);
  const meaningful = ranked.filter((x) => x.r < 4);
  return (meaningful.length ? meaningful : ranked).slice(0, max).map((x) => x.l);
}
