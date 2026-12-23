export declare const TASK_STATE_KEY: string;
export declare const PERSISTED_PLAN_KEY: string;
export declare const LOG_MAX_ENTRIES: number;
export declare const LOG_MAX_BYTES: number;

export interface TaskState {
  taskId: string;
  stepId: number;
  status: string;
  taskNotes: string;
  done: number[];
  next: string[];
  target: { tabId: number; frameId: number; documentId: string; origin: string } | null;
  inFlight: { stepId: number; actionKind: string; sideEffect: boolean; target: string; startedAt: number } | null;
  checkpoint: { stepId: number; summary: string; at: number } | null;
  cancelled: boolean;
  updatedAt: number;
}

export declare function createTaskState(input?: {
  taskId?: string;
  target?: { tabId?: number; frameId?: number; documentId?: string; origin?: string } | null;
  taskNotes?: string;
  next?: string[];
}): TaskState;

export declare function markInFlight(
  task: TaskState,
  input: { stepId?: number; actionKind?: string; sideEffect?: boolean; target?: string },
): TaskState;

export declare function commitCheckpoint(
  task: TaskState,
  input: { stepId?: number; summary?: string },
): TaskState;

export declare function cancelTask(task: TaskState): TaskState;

export declare function evaluateRecovery(
  task: TaskState | null | undefined,
  context: { tabExists?: boolean; sameOrigin?: boolean; hasPermission?: boolean },
): { action: 'ignore' | 'pause' | 'resume'; code?: string; reason?: string; stepId?: number; retrySafeInFlight?: boolean };

export declare function sanitizePlanForLocalStorage(task: TaskState | null | undefined): {
  taskId: string;
  stepId: number;
  done: number[];
  next: string[];
  origin: string;
  requiresUserConfirm: true;
  savedAt: number;
} | null;

export declare function createAlarmGuard(): {
  tryAcquire(): boolean;
  release(): void;
  isRunning(): boolean;
};

export declare function appendActionLog(
  existingEntries: any[],
  rawEntry: Record<string, unknown>,
  options?: { maxEntries?: number; maxBytes?: number },
): any[];
