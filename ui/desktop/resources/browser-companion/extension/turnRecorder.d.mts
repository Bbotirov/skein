export interface TurnEvent {
  type: string;
  text?: string;
  [key: string]: unknown;
}
export function createTurnRecorder(): {
  record(requestId: string, event: TurnEvent): number;
  replay(requestId: string): { events: TurnEvent[]; seq: number } | null;
};
