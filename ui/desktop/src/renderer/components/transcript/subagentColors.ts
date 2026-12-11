import type { ToolCallItem, TranscriptMessage } from '../../../shared/chat';
import { collectSubagentTools } from './subagentGrouping';

export interface SubagentColor {
  name: string;
  /** Main stop (HSL lightness ~74%): dot, text accents, data attributes. */
  hex: string;
  /** Second, lighter stop (~80%) of the soft gradient, hue shifted ~22°. */
  to: string;
}

/** Soft pastel identity colors (HSL L 74-80%) that read on the dark theme; contrast checked in unit tests. */
export const SUBAGENT_PALETTE: readonly SubagentColor[] = [
  { name: 'rose', hex: '#EC8DAD', to: '#F0ABA8' },
  { name: 'amber', hex: '#ECC98D', to: '#F0F0A8' },
  { name: 'teal', hex: '#8DECE3', to: '#A8DDF0' },
  { name: 'sky', hex: '#8DC6EC', to: '#A8B9F0' },
  { name: 'violet', hex: '#B08DEC', to: '#DDA8F0' },
  { name: 'lime', hex: '#C6EC8D', to: '#B9F0A8' },
  { name: 'coral', hex: '#ECA38D', to: '#F0D3A8' },
  { name: 'indigo', hex: '#8D9AEC', to: '#B9A8F0' },
  { name: 'gold', hex: '#ECDD8D', to: '#E1F0A8' },
  { name: 'mint', hex: '#8DECB6', to: '#A8F0E1' },
];

export function subagentGradient(color: Pick<SubagentColor, 'hex' | 'to'>, direction = '135deg'): string {
  return `linear-gradient(${direction}, ${color.hex}, ${color.to})`;
}

/** FNV-1a 32-bit: stable across runs and platforms, no randomness. */
export function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function subagentColorKey(tool: Pick<ToolCallItem, 'id' | 'subagent' | 'summary'>): string {
  return tool.subagent?.subagentSessionId || tool.id || tool.subagent?.source || tool.summary || 'subagent';
}

export function colorIndexForKey(key: string): number {
  return hashString(key) % SUBAGENT_PALETTE.length;
}

/**
 * Colors for all subagents of one task, in transcript order. Each starts at its hash slot; a slot
 * already taken by an earlier subagent of the same task moves to the next free one, so siblings
 * differ while the result stays the same after a restart (replay keeps the order).
 */
export function assignSubagentColors(keys: string[]): Map<string, SubagentColor> {
  const out = new Map<string, SubagentColor>();
  const used = new Set<number>();
  for (const key of keys) {
    if (out.has(key)) continue;
    let idx = colorIndexForKey(key);
    if (used.size < SUBAGENT_PALETTE.length) {
      while (used.has(idx)) idx = (idx + 1) % SUBAGENT_PALETTE.length;
    }
    used.add(idx);
    out.set(key, SUBAGENT_PALETTE[idx]);
  }
  return out;
}

export function colorWithAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** One color map per task, shared by the chat cards and the Task feed rows. */
export function subagentColorsForMessages(messages: TranscriptMessage[]): Map<string, SubagentColor> {
  return assignSubagentColors(collectSubagentTools(messages).map(({ tool }) => subagentColorKey(tool)));
}

export function pickSubagentColor(colors: Map<string, SubagentColor>, tool: ToolCallItem): SubagentColor {
  return colors.get(subagentColorKey(tool)) ?? SUBAGENT_PALETTE[colorIndexForKey(subagentColorKey(tool))];
}
