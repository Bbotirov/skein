import { create } from 'zustand';
import type { TerminalInfo } from '../../shared/workspaceTools';

export interface TerminalTab extends TerminalInfo {
  exitCode?: number;
}

interface TerminalState {
  tabs: TerminalTab[];
  activeId: string | null;
  addTab: (info: TerminalInfo) => void;
  setActive: (id: string) => void;
  markExited: (id: string, exitCode: number) => void;
  removeTab: (id: string) => void;
  clear: () => void;
}

export const useTerminalStore = create<TerminalState>((set) => ({
  tabs: [],
  activeId: null,
  addTab: (info) => set((s) => ({ tabs: [...s.tabs, info], activeId: info.id })),
  setActive: (id) => set({ activeId: id }),
  markExited: (id, exitCode) =>
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, exitCode } : t)) })),
  removeTab: (id) =>
    set((s) => {
      const tabs = s.tabs.filter((t) => t.id !== id);
      const activeId = s.activeId === id ? (tabs[tabs.length - 1]?.id ?? null) : s.activeId;
      return { tabs, activeId };
    }),
  clear: () => set({ tabs: [], activeId: null }),
}));

type Listener = (data: string, seq: number) => void;
const listeners = new Map<string, Listener>();
let wired = false;

/** One IPC subscription for all terminals. */
export function ensureTerminalEvents(): void {
  if (wired || typeof window === 'undefined' || !window.qoder?.terminal) return;
  wired = true;
  window.qoder.terminal.onData(({ id, data, seq }) => listeners.get(id)?.(data, seq));
  window.qoder.terminal.onExit(({ id, exitCode }) => useTerminalStore.getState().markExited(id, exitCode));
}

/**
 * Attaches a view: the scrollback is written first, then live chunks newer than it.
 * Chunks that arrive while the scrollback is being fetched are held and de-duplicated by seq.
 */
export function attachTerminal(id: string, write: (data: string) => void): () => void {
  let ready = false;
  let lastSeq = 0;
  const held: Array<[string, number]> = [];
  const listener: Listener = (data, seq) => {
    if (!ready) {
      held.push([data, seq]);
      return;
    }
    if (seq > lastSeq) {
      lastSeq = seq;
      write(data);
    }
  };
  listeners.set(id, listener);
  void window.qoder.terminal.scrollback(id).then(({ text, seq }) => {
    if (listeners.get(id) !== listener) return;
    if (text) write(text);
    lastSeq = seq;
    ready = true;
    for (const [data, s] of held) listener(data, s);
    held.length = 0;
  });
  return () => {
    if (listeners.get(id) === listener) listeners.delete(id);
  };
}
