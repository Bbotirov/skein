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
  spriteVersion?: 1 | 2;
  spriteSheetPath?: string;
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
    | 'hidePet';
  screenX?: number;
  screenY?: number;
}
