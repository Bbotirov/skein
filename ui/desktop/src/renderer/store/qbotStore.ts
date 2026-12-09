import { create } from 'zustand';
import type {
  QBotAvatarId,
  QBotCreateInput,
  QBotRecord,
  QBotUpdateInput,
} from '../../shared/qbot';

interface QBotState {
  qbots: QBotRecord[];
  loaded: boolean;
  selectedQBotId: string | null;
  editorOpen: boolean;
  editingQBot: QBotRecord | null;
  draftAvatar: QBotAvatarId;

  loadQBots: () => Promise<void>;
  setSelectedQBotId: (id: string | null) => void;
  openCreateModal: (avatar?: QBotAvatarId) => void;
  openEditModal: (qbot: QBotRecord) => void;
  closeEditor: () => void;
  createQBot: (input: QBotCreateInput) => Promise<QBotRecord | null>;
  updateQBot: (id: string, patch: QBotUpdateInput) => Promise<QBotRecord | null>;
  duplicateQBot: (id: string) => Promise<QBotRecord | null>;
  deleteQBot: (id: string) => Promise<boolean>;
}

export const useQBotStore = create<QBotState>((set, get) => ({
  qbots: [],
  loaded: false,
  selectedQBotId: null,
  editorOpen: false,
  editingQBot: null,
  draftAvatar: 'qoduck-02',

  loadQBots: async () => {
    if (typeof window === 'undefined' || !window.qoder?.qbots) {
      set({ loaded: true });
      return;
    }
    const list = await window.qoder.qbots.list();
    set((s) => ({
      qbots: list,
      loaded: true,
      selectedQBotId:
        s.selectedQBotId && list.some((b) => b.id === s.selectedQBotId)
          ? s.selectedQBotId
          : (list[0]?.id ?? null),
    }));
  },

  setSelectedQBotId: (id) => set({ selectedQBotId: id }),

  openCreateModal: (avatar) =>
    set((s) => ({
      editorOpen: true,
      editingQBot: null,
      draftAvatar: avatar ?? s.draftAvatar ?? 'qoduck-02',
    })),

  openEditModal: (qbot) =>
    set({
      editorOpen: true,
      editingQBot: qbot,
      draftAvatar: qbot.avatar,
    }),

  closeEditor: () =>
    set({
      editorOpen: false,
      editingQBot: null,
    }),

  createQBot: async (input) => {
    if (typeof window === 'undefined' || !window.qoder?.qbots) return null;
    const created = await window.qoder.qbots.create(input);
    set((s) => ({
      qbots: [created, ...s.qbots],
      selectedQBotId: created.id,
      editorOpen: false,
      editingQBot: null,
    }));
    return created;
  },

  updateQBot: async (id, patch) => {
    if (typeof window === 'undefined' || !window.qoder?.qbots) return null;
    const updated = await window.qoder.qbots.update(id, patch);
    if (!updated) return null;
    set((s) => ({
      qbots: s.qbots.map((q) => (q.id === id ? updated : q)),
      editorOpen: false,
      editingQBot: null,
    }));
    return updated;
  },

  duplicateQBot: async (id) => {
    if (typeof window === 'undefined' || !window.qoder?.qbots) return null;
    const dup = await window.qoder.qbots.duplicate(id);
    if (!dup) return null;
    set((s) => ({
      qbots: [dup, ...s.qbots],
      selectedQBotId: dup.id,
    }));
    return dup;
  },

  deleteQBot: async (id) => {
    if (typeof window === 'undefined' || !window.qoder?.qbots) return false;
    const ok = await window.qoder.qbots.delete(id);
    if (!ok) return false;
    const remaining = get().qbots.filter((q) => q.id !== id);
    set((s) => ({
      qbots: remaining,
      selectedQBotId:
        s.selectedQBotId === id ? (remaining[0]?.id ?? null) : s.selectedQBotId,
    }));
    return true;
  },
}));
