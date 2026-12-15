import { create } from 'zustand';
import type { RecordingContinuePayload, RecordingUiState } from '../../shared/recordReplay';

interface RecordReplayState {
  state: RecordingUiState | null;
  loaded: boolean;
  init: () => Promise<void>;
  apply: (state: RecordingUiState) => void;
  stopAndKeep: () => Promise<RecordingUiState | null>;
  discard: () => Promise<RecordingUiState | null>;
}

export const useRecordReplayStore = create<RecordReplayState>((set, get) => ({
  state: null,
  loaded: false,
  init: async () => {
    if (get().loaded) return;
    try {
      const state = await window.qoder?.recordReplay?.getState?.();
      set({ state: state ?? null, loaded: true });
    } catch {
      set({ loaded: true });
    }
  },
  apply: (state) => set({ state }),
  stopAndKeep: async () => {
    const state = await window.qoder.recordReplay.stopAndKeep();
    set({ state });
    return state;
  },
  discard: async () => {
    const state = await window.qoder.recordReplay.discard();
    set({ state });
    return state;
  },
}));

export function subscribeRecordReplay(onContinue: (payload: RecordingContinuePayload) => void): () => void {
  const api = window.qoder?.recordReplay;
  if (!api) return () => undefined;
  const offChanged = api.onChanged((state) => useRecordReplayStore.getState().apply(state));
  const offContinue = api.onContinue((payload) => onContinue(payload));
  void useRecordReplayStore.getState().init();
  return () => {
    offChanged();
    offContinue();
  };
}
