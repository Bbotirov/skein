import { describe, expect, it } from 'vitest';
import { clampMenuPosition } from '../components/ui/menuPosition';

const menuSize = { width: 240, height: 320 };
const viewport = { width: 1440, height: 900 };

describe('clampMenuPosition', () => {
  it('opens the menu at the pointer when it fits', () => {
    expect(clampMenuPosition({ left: 300, top: 200 }, menuSize, viewport)).toEqual({ left: 300, top: 200 });
  });

  it('keeps the menu inside the viewport at every corner', () => {
    expect(clampMenuPosition({ left: 0, top: 0 }, menuSize, viewport)).toEqual({ left: 8, top: 8 });
    expect(clampMenuPosition({ left: 1438, top: 898 }, menuSize, viewport)).toEqual({
      left: 1440 - 240 - 8,
      top: 900 - 320 - 8,
    });
  });

  it('shows the top of a menu taller than the window', () => {
    expect(clampMenuPosition({ left: 50, top: 100 }, { width: 240, height: 700 }, { width: 560, height: 480 }).top).toBe(8);
  });
});
