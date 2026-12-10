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
