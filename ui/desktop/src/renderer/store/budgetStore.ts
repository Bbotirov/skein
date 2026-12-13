import { create } from 'zustand';
import {
  hasActiveBudgetLimits,
  type SessionBudgetConfig,
} from '../../shared/sessionBudget';

const STORAGE_KEY = 'skein.sessionBudgets';

function readPersistedBudgets(): Record<string, SessionBudgetConfig> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, SessionBudgetConfig> = {};
    for (const [taskId, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const rec = val as Record<string, unknown>;
      const cfg: SessionBudgetConfig = {
        mode: rec.mode === 'hard' ? 'hard' : 'soft',
        maxTurns: typeof rec.maxTurns === 'number' && rec.maxTurns > 0 ? rec.maxTurns : undefined,
        maxMinutes: typeof rec.maxMinutes === 'number' && rec.maxMinutes > 0 ? rec.maxMinutes : undefined,
        maxTokens: typeof rec.maxTokens === 'number' && rec.maxTokens > 0 ? rec.maxTokens : undefined,
        startedAt: typeof rec.startedAt === 'number' && rec.startedAt > 0 ? rec.startedAt : undefined,
      };
      if (hasActiveBudgetLimits(cfg)) result[taskId] = cfg;
    }
    return result;
  } catch {
    return {};
  }
}

function writePersistedBudgets(next: Record<string, SessionBudgetConfig>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export interface BudgetNotifyFlags {
  warned?: boolean;
  exceeded?: boolean;
}

interface BudgetState {
  budgetsByTask: Record<string, SessionBudgetConfig>;
  notifiedState: Record<string, BudgetNotifyFlags>;
  setBudget: (taskId: string, config: SessionBudgetConfig) => void;
  clearBudget: (taskId: string) => void;
  markNotified: (taskId: string, level: 'warn' | 'exceeded') => void;
}

export const useBudgetStore = create<BudgetState>((set, get) => ({
  budgetsByTask: readPersistedBudgets(),
  notifiedState: {},

  setBudget: (taskId, config) => {
    const normalized: SessionBudgetConfig = {
      mode: config.mode === 'hard' ? 'hard' : 'soft',
      maxTurns: config.maxTurns && config.maxTurns > 0 ? Math.floor(config.maxTurns) : undefined,
      maxMinutes: config.maxMinutes && config.maxMinutes > 0 ? Math.floor(config.maxMinutes) : undefined,
      maxTokens: config.maxTokens && config.maxTokens > 0 ? Math.floor(config.maxTokens) : undefined,
      startedAt: config.startedAt ?? Date.now(),
    };
    const nextBudgets = { ...get().budgetsByTask };
    if (hasActiveBudgetLimits(normalized)) {
      nextBudgets[taskId] = normalized;
    } else {
      delete nextBudgets[taskId];
    }
    const nextNotified = { ...get().notifiedState };
    delete nextNotified[taskId];
    writePersistedBudgets(nextBudgets);
    set({ budgetsByTask: nextBudgets, notifiedState: nextNotified });
  },

  clearBudget: (taskId) => {
    const nextBudgets = { ...get().budgetsByTask };
    delete nextBudgets[taskId];
    const nextNotified = { ...get().notifiedState };
    delete nextNotified[taskId];
    writePersistedBudgets(nextBudgets);
    set({ budgetsByTask: nextBudgets, notifiedState: nextNotified });
  },

  markNotified: (taskId, level) => {
    set((s) => {
      const prev = s.notifiedState[taskId] ?? {};
      return {
        notifiedState: {
          ...s.notifiedState,
          [taskId]: {
            ...prev,
            ...(level === 'warn' ? { warned: true } : { exceeded: true }),
          },
        },
      };
    });
  },
}));
