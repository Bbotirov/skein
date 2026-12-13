export type PetPhase = 'idle' | 'running' | 'waiting' | 'review' | 'failed';

export type PetVisualKey =
  | 'idle'
  | 'running'
  | 'waiting'
  | 'review'
  | 'failed'
  | 'waving'
  | 'jumping'
  | 'runningLeft'
  | 'runningRight'
  | 'lookLeft'
  | 'lookRight'
  | 'idleEye';

export interface PetCatalogEntry {
  id: string;
  name: string;
  source: 'builtin';
}

/** S25: the only pet. Older configs with another appearance are read as this one. */
export const PET_ID = 'qoduck';

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${String(s % 60).padStart(2, '0')}s`;
}

/** S25: one activity card next to the pet per task that ran recently (newest first). */
export interface PetTaskCard {
  sessionId: string;
  title: string;
  status: 'running' | 'waiting' | 'done' | 'failed' | 'stopped';
  /** "Running · <tool or command>", "Waiting for approval", "Done · 1m 12s" … (English; the pet localizes from status + label). */
  detail: string;
  /** What runs now: '' while the model thinks, else the tool or command. */
  label: string;
  /** Last lines of the model's reasoning while it streams (cleared when the turn ends). */
  thinking: string;
  startedAt: number;
  endedAt?: number;
}

export interface DesktopPetState {
  enabled: boolean;
  activePetId: string;
  phase: PetPhase;
  sizePercent: number;
  activityWidth: number;
  activityOpen: boolean;
  activeTaskId: string | null;
  activeTaskTitle: string;
  activeDetail: string;
  /** S25: activity cards (stack next to the pet). */
  tasks: PetTaskCard[];
  /** S25: the card bubble next to the pet (pet toolbar → Activity hides it and the window shrinks). */
  bubbleOpen: boolean;
}

export interface PetPointerSample {
  direction: number | null;
  dx: number;
  dy: number;
  withinRadius: boolean;
}

export interface PetActionPayload {
  action:
    | 'openWorkbench'
    | 'contextMenu'
    | 'dragStart'
    | 'dragMove'
    | 'dragEnd'
    | 'toggleActivity'
    | 'startVoice'
    | 'stopActiveTask'
    | 'hidePet'
    | 'openTask'
    | 'stopTask'
    | 'layout';
  screenX?: number;
  screenY?: number;
  /** openTask / stopTask. */
  sessionId?: string;
  /** layout: the size the pet surface needs (bubble + sprite), CSS px. */
  width?: number;
  height?: number;
}
