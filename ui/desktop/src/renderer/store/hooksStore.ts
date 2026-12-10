import { create } from 'zustand';
import type { HooksSnapshot, HookTurn } from '../../shared/hooks';

interface HooksStoreState {
  turnsBySession: Record<string, HookTurn[]>;
  snapshot: HooksSnapshot | null;
  loadTurns: (sessionId: string) => Promise<void>;
  loadSnapshot: (cwd?: string) => Promise<void>;
}

let listening = false;

export const useHooksStore = create<HooksStoreState>((set, get) => ({
  turnsBySession: {},
  snapshot: null,
  loadTurns: async (sessionId) => {
    if (typeof window === 'undefined' || !window.qoder?.hooks) return;
    if (!listening) {
      listening = true;
      window.qoder.hooks.onChanged(({ sessionId: changed }) => {
        const loaded = Object.keys(get().turnsBySession);
        for (const id of changed ? [changed] : loaded) if (loaded.includes(id)) void get().loadTurns(id);
        void get().loadSnapshot();
      });
    }
    const turns = await window.qoder.hooks.turns(sessionId).catch(() => []);
    set((s) => ({ turnsBySession: { ...s.turnsBySession, [sessionId]: turns } }));
  },
  loadSnapshot: async (cwd) => {
    if (typeof window === 'undefined' || !window.qoder?.hooks) return;
    const snapshot = await window.qoder.hooks.snapshot(cwd).catch(() => null);
    if (snapshot) set({ snapshot });
  },
}));

function norm(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function promptsMatch(hookPrompt: string, userText: string): boolean {
  const a = norm(hookPrompt);
  const b = norm(userText);
  if (!a || !b) return false;
  return a === b || a.startsWith(b.slice(0, 120)) || b.startsWith(a.slice(0, 120));
}

/**
 * Attaches each hooks turn to a user prompt: the n-th occurrence of the same prompt text maps to the
 * n-th matching hooks turn, so repeated prompts and turns without hooks do not shift the mapping.
 */
export function matchHookTurn(turns: HookTurn[], userText: string, occurrence: number): HookTurn | null {
  const candidates = turns.filter((t) => promptsMatch(t.prompt, userText));
  return candidates[occurrence] ?? null;
}
