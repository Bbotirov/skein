import { beforeEach, describe, expect, it } from 'vitest';
import type { MessageAttachment } from '../../shared/chat';
import { useLightboxStore } from '../store/lightboxStore';

const ITEMS: MessageAttachment[] = [
  { id: '1', name: 'one.png', kind: 'image', previewUrl: 'data:image/png;base64,AAA' },
  { id: '2', name: 'two.mp4', kind: 'video', path: 'C:\\w\\two.mp4' },
  { id: '3', name: 'three.txt', kind: 'file', path: 'C:\\w\\three.txt', size: 42 },
];

describe('renderer/store/lightboxStore (S21.2 P3)', () => {
  beforeEach(() => {
    useLightboxStore.getState().closeLightbox();
  });

  it('stays closed when opened with an empty list', () => {
    useLightboxStore.getState().openLightbox([]);
    const st = useLightboxStore.getState();
    expect(st.open).toBe(false);
    expect(st.items).toEqual([]);
  });

  it('opens at clamped index, cycles next/prev, jumps, and closes cleanly', () => {
    useLightboxStore.getState().openLightbox(ITEMS, 10, 'sess-1');
    expect(useLightboxStore.getState()).toMatchObject({
      open: true,
      index: 2,
      sessionId: 'sess-1',
    });

    useLightboxStore.getState().goNext();
    expect(useLightboxStore.getState().index).toBe(0);

    useLightboxStore.getState().goPrev();
    expect(useLightboxStore.getState().index).toBe(2);

    useLightboxStore.getState().goTo(1);
    expect(useLightboxStore.getState().index).toBe(1);

    useLightboxStore.getState().closeLightbox();
    expect(useLightboxStore.getState()).toMatchObject({
      open: false,
      items: [],
      index: 0,
      sessionId: undefined,
    });
  });
});
