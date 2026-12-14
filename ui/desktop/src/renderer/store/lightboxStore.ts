import { create } from 'zustand';
import type { MessageAttachment } from '../../shared/chat';

interface LightboxState {
  open: boolean;
  items: MessageAttachment[];
  index: number;
  sessionId?: string;
  openLightbox: (items: MessageAttachment[], index?: number, sessionId?: string) => void;
  closeLightbox: () => void;
  goPrev: () => void;
  goNext: () => void;
  goTo: (index: number) => void;
}

export const useLightboxStore = create<LightboxState>((set, get) => ({
  open: false,
  items: [],
  index: 0,
  sessionId: undefined,

  openLightbox: (items, index = 0, sessionId) => {
    if (!items || items.length === 0) {
      set({ open: false, items: [], index: 0, sessionId: undefined });
      return;
    }
    const clamped = Math.max(0, Math.min(items.length - 1, Math.floor(index)));
    set({ open: true, items: [...items], index: clamped, sessionId });
  },

  closeLightbox: () => set({ open: false, items: [], index: 0, sessionId: undefined }),

  goPrev: () => {
    const { items, index } = get();
    if (items.length <= 1) return;
    set({ index: (index - 1 + items.length) % items.length });
  },

  goNext: () => {
    const { items, index } = get();
    if (items.length <= 1) return;
    set({ index: (index + 1) % items.length });
  },

  goTo: (index) => {
    const { items } = get();
    if (items.length === 0) return;
    set({ index: Math.max(0, Math.min(items.length - 1, Math.floor(index))) });
  },
}));
