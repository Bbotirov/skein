export const WORKING_TAB_TTL_MS: number;

export interface WorkingTab {
  current(): number;
  use(id: number | undefined): void;
  forget(id?: number): void;
}

export function createWorkingTab(options?: { ttlMs?: number; now?: () => number }): WorkingTab;
export function userIsWatching(workingTabId: number, frontTabId: number | undefined): boolean;
export function actionNotes(outcome?: { coveredBy?: string; moved?: boolean }): string[];
