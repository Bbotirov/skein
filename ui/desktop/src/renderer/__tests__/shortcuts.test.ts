import { describe, expect, it } from 'vitest';
import { DEFAULT_SHORTCUTS } from '../settings/VoiceAndAttentionPanels';

describe('C2 keyboard shortcuts', () => {
  it('defines unique ids and non-conflicting default combos', () => {
    const ids = new Set<string>();
    const combos = new Set<string>();
    for (const s of DEFAULT_SHORTCUTS) {
      expect(ids.has(s.id)).toBe(false);
      ids.add(s.id);
      const norm = s.defaultCombo.toLowerCase();
      expect(combos.has(norm)).toBe(false);
      combos.add(norm);
    }
    expect(ids.has('input.focus')).toBe(true);
    expect(ids.has('tools.preview')).toBe(true);
    expect(ids.has('task.stop')).toBe(true);
    expect(ids.has('task.compact')).toBe(true);
    expect(ids.has('help.shortcuts')).toBe(true);
  });
});
