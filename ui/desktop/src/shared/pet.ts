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
  source: 'builtin' | 'petdex';
  slug?: string;
  displayName?: string;
  version?: 1 | 2;
  rows?: number;
  cellWidth?: number;
  cellHeight?: number;
}

export interface PetSheetPayload {
  ok: boolean;
  dataUrl?: string;
  id?: string;
  displayName?: string;
  columns?: number;
  rows?: number;
  cellWidth?: number;
  cellHeight?: number;
  version?: 1 | 2;
  error?: string;
}

export interface PetdexImportResult {
  ok: boolean;
  pet?: import('./petdex').InstalledPetdex;
  cached?: boolean;
  error?: string;
  catalog: PetCatalogEntry[];
}

/** S25: the only pet. Older configs with another appearance are read as this one. */
export const PET_ID = 'qoduck';

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${String(s % 60).padStart(2, '0')}s`;
}

export interface PetWindowPlacementInput {
  anchorRightX: number;
  anchorBottomY: number;
  spriteColWidth: number;
  windowWidth: number;
  windowHeight: number;
  workArea: { x: number; y: number; width: number; height: number };
}

export interface PetWindowPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
  bubbleSide: 'left' | 'right';
}

/**
 * Computes the pet window bounds anchored to Qoduck's own sprite column.
 * The bubble opens to the left of Qoduck by default and flips to the right
 * when Qoduck is dragged near the left edge of the work area.
 */
export function computePetWindowPlacement(input: PetWindowPlacementInput): PetWindowPlacement {
  const { anchorRightX, anchorBottomY, spriteColWidth, windowWidth, windowHeight, workArea } = input;
  const spriteLeftX = anchorRightX - spriteColWidth;
  const hasBubble = windowWidth > spriteColWidth;
  const spaceLeft = spriteLeftX - workArea.x;
  const spaceRight = workArea.x + workArea.width - anchorRightX;
  const bubbleSide: 'left' | 'right' =
    hasBubble && anchorRightX - windowWidth < workArea.x && spaceRight > spaceLeft ? 'right' : 'left';
  const x = bubbleSide === 'left' ? anchorRightX - windowWidth : spriteLeftX;
  const y = Math.max(workArea.y, anchorBottomY - windowHeight);
  return { x, y, width: windowWidth, height: windowHeight, bubbleSide };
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
  /** S21.1: which side of Qoduck the anchored bubble appears on (flips near left screen edge). */
  bubbleSide?: 'left' | 'right';
}

export interface PetPointerSample {
  direction: number | null;
  dx: number;
  dy: number;
  withinRadius: boolean;
  /** True when the cursor is directly over Qoduck's sprite hit area. */
  onPet?: boolean;
}

/**
 * S25 / S21.1: where Qoduck should look or jump:
 * - Reaction radius equals the sprite's current diameter (scales with sizePercent).
 * - Inside the inner hit radius (`~0.44 * spriteSize`), `onPet` is true (triggers one-shot jump).
 * - In the surrounding ring, returns 16 sectors clockwise from up (0) through right (4), down (8), left (12).
 */
export function petPointerSample(dx: number, dy: number, spriteSize = 128): PetPointerSample {
  const size = Math.max(32, Number(spriteSize) || 128);
  const radius = size;
  const onPetRadius = Math.max(18, Math.round(size * 0.44));
  const dist = Math.hypot(dx, dy);
  if (dist > radius) {
    return { direction: null, dx: Math.round(dx), dy: Math.round(dy), withinRadius: false, onPet: false };
  }
  if (dist <= onPetRadius) {
    return { direction: null, dx: Math.round(dx), dy: Math.round(dy), withinRadius: true, onPet: true };
  }
  const angle = Math.atan2(dx, -dy);
  const direction = ((Math.round(angle / (Math.PI / 8)) % 16) + 16) % 16;
  return { direction, dx: Math.round(dx), dy: Math.round(dy), withinRadius: true, onPet: false };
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
