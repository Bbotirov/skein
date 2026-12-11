import { describe, expect, it } from 'vitest';
import type { ToolCallItem, TranscriptMessage } from '../../shared/chat';
import {
  assignSubagentColors,
  colorIndexForKey,
  contrastRatio,
  hashString,
  pickSubagentColor,
  SUBAGENT_PALETTE,
  subagentColorKey,
  subagentColorsForMessages,
  subagentGradient,
} from '../components/transcript/subagentColors';

const BG_APP = '#10110e';

const delegate = (id: string, subId?: string): ToolCallItem => ({
  id,
  name: 'RunSubagent',
  summary: 'task',
  status: 'done',
  subagent: subId ? { subagentSessionId: subId } : {},
});

const transcript = (tools: ToolCallItem[]): TranscriptMessage[] =>
  [
    {
      id: 'm1',
      role: 'assistant',
      createdAt: 0,
      blocks: [{ type: 'tool_group', startedAt: 0, tools }],
    },
  ] as unknown as TranscriptMessage[];

describe('subagent identity colors', () => {
  it('has ~10 distinct light colors readable on the dark theme', () => {
    expect(SUBAGENT_PALETTE.length).toBe(10);
    expect(new Set(SUBAGENT_PALETTE.map((c) => c.hex.toLowerCase())).size).toBe(10);
    for (const c of SUBAGENT_PALETTE) expect(contrastRatio(c.hex, BG_APP)).toBeGreaterThanOrEqual(4.5);
  });

  it('S18: soft pastel gradients, L 70-80%, both stops readable, fixed name order', () => {
    expect(SUBAGENT_PALETTE.map((c) => c.name)).toEqual(['rose', 'amber', 'teal', 'sky', 'violet', 'lime', 'coral', 'indigo', 'gold', 'mint']);
    const lightness = (hex: string) => {
      const n = parseInt(hex.slice(1), 16);
      const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      return (Math.max(...ch) + Math.min(...ch)) / 2 / 255;
    };
    for (const c of SUBAGENT_PALETTE) {
      expect(lightness(c.hex)).toBeGreaterThanOrEqual(0.7);
      expect(lightness(c.hex)).toBeLessThanOrEqual(0.8);
      expect(lightness(c.to)).toBeLessThanOrEqual(0.82);
      expect(contrastRatio(c.to, BG_APP)).toBeGreaterThanOrEqual(4.5);
      expect(subagentGradient(c)).toBe(`linear-gradient(135deg, ${c.hex}, ${c.to})`);
    }
  });

  it('hash is deterministic (no randomness)', () => {
    expect(hashString('sub-1')).toBe(hashString('sub-1'));
    expect(colorIndexForKey('sub-1')).toBe(colorIndexForKey('sub-1'));
  });

  it('key prefers subagent session id, then tool call id', () => {
    expect(subagentColorKey(delegate('call_1', 's-9'))).toBe('s-9');
    expect(subagentColorKey(delegate('call_1'))).toBe('call_1');
  });

  it('two subagents in one task get different colors, stable after a replay', () => {
    const msgs = transcript([delegate('c1', 'sA'), delegate('c2', 'sB')]);
    const a = subagentColorsForMessages(msgs);
    const b = subagentColorsForMessages(transcript([delegate('c1', 'sA'), delegate('c2', 'sB')]));
    expect(a.get('sA')!.hex).not.toBe(a.get('sB')!.hex);
    expect(b.get('sA')).toEqual(a.get('sA'));
    expect(pickSubagentColor(a, delegate('c2', 'sB'))).toEqual(a.get('sB'));
  });

  it('palette is cyclic: siblings beyond its size wrap around', () => {
    const keys = Array.from({ length: 23 }, (_, i) => `sub-${i}`);
    const map = assignSubagentColors(keys);
    const first10 = new Set(keys.slice(0, 10).map((k) => map.get(k)!.hex));
    expect(first10.size).toBe(10);
    for (const k of keys) expect(SUBAGENT_PALETTE).toContainEqual(map.get(k));
  });
});
