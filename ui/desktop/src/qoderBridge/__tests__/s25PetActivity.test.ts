import { describe, expect, it } from 'vitest';
import { DONE_CARD_MS, PetActivityModel, REVIEW_MS, tailThinking, THINKING_LINES } from '../petActivity';
import { petToolLabel } from '../registerBridge';
import { computePetWindowPlacement, petPointerSample } from '../../shared/pet';
import { SettingsSchema } from '../../shared/settings';

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe('S25 pet activity model', () => {
  it('two parallel tasks give two cards; the pet runs while either runs', () => {
    const c = clock();
    const m = new PetActivityModel(c.now);
    m.runStart('a', 'Task A');
    m.runStart('b', 'Task B');
    m.toolStart('a', 'Task A', 'npm test');
    expect(m.tasks().map((x) => x.sessionId)).toEqual(['b', 'a']);
    expect(m.tasks().find((x) => x.sessionId === 'a')?.detail).toBe('Running · npm test');
    expect(m.phase()).toBe('running');
    m.runEnd('a', 'done');
    expect(m.phase()).toBe('running');
    m.runEnd('b', 'done');
    expect(m.phase()).toBe('review');
  });

  it('done card carries the duration; review then idle; finished cards expire', () => {
    const c = clock();
    const m = new PetActivityModel(c.now);
    m.runStart('a', 'Task A');
    c.advance(65_000);
    m.runEnd('a', 'done');
    const card = m.tasks()[0];
    expect(card.status).toBe('done');
    expect(card.detail).toBe('Done · 1m 05s');
    expect(m.phase()).toBe('review');
    c.advance(REVIEW_MS);
    m.tick();
    expect(m.phase()).toBe('idle');
    expect(m.tasks()).toHaveLength(1);
    c.advance(DONE_CARD_MS);
    expect(m.tick()).toBe(true);
    expect(m.tasks()).toHaveLength(0);
  });

  it('approval wins over running; stopping a task plays no review', () => {
    const m = new PetActivityModel(clock().now);
    m.runStart('a', 'A');
    m.runStart('b', 'B');
    m.approval('a', true);
    expect(m.phase()).toBe('waiting');
    m.approval('a', false);
    expect(m.phase()).toBe('running');
    m.runEnd('a', 'stopped');
    m.runEnd('b', 'stopped');
    expect(m.tasks().every((x) => x.status === 'stopped')).toBe(true);
    expect(m.phase()).toBe('idle');
  });

  it('a failed turn shows the failed pose', () => {
    const m = new PetActivityModel(clock().now);
    m.runStart('a', 'A');
    m.runEnd('a', 'failed');
    expect(m.phase()).toBe('failed');
  });

  it('thinking streams into the card, keeps the last lines and is cleared at turn end', () => {
    const m = new PetActivityModel(clock().now);
    m.runStart('a', 'A');
    m.toolStart('a', 'A', 'shell');
    for (let i = 0; i < 12; i += 1) expect(m.thinking('a', `line ${i}\n`)).toBe(true);
    const card = m.tasks()[0];
    expect(card.detail).toBe('Running · Thinking');
    expect(card.label).toBe('');
    const lines = card.thinking.split('\n').filter(Boolean);
    expect(lines.length).toBeLessThanOrEqual(THINKING_LINES);
    expect(lines.at(-1)).toBe('line 11');
    m.runEnd('a', 'done');
    expect(m.tasks()[0].thinking).toBe('');
    expect(m.thinking('a', 'late')).toBe(false);
  });

  it('tailThinking caps very long text', () => {
    expect(tailThinking('x'.repeat(5000)).length).toBeLessThanOrEqual(901);
  });

  it('pet card label: command summary, else the tool name without the extension prefix', () => {
    expect(petToolLabel('  npm   run build ', 'developer__shell')).toBe('npm run build');
    expect(petToolLabel('', 'developer__shell')).toBe('shell');
    expect(petToolLabel('y'.repeat(200), 'x').length).toBe(80);
  });

  it('older configs with another pet read as qoduck', () => {
    expect(SettingsSchema.parse({ desktopPet: { appearance: 'kleidisDog' } }).desktopPet.appearance).toBe('qoduck');
    expect(SettingsSchema.parse({}).desktopPet.appearance).toBe('qoduck');
  });

  it('clearFinished drops completed cards while preserving active tasks', () => {
    const c = clock();
    const m = new PetActivityModel(c.now);
    m.runStart('old', 'Old task');
    c.advance(1000);
    m.runEnd('old', 'done');
    m.runStart('active', 'Active task');
    expect(m.tasks().length).toBe(2);

    m.clearFinished();
    expect(m.tasks().map((t) => t.sessionId)).toEqual(['active']);
    expect(m.phase()).toBe('running');
  });

  it('showTasks defaults to true and persists false in desktopPet settings', () => {
    expect(SettingsSchema.parse({}).desktopPet.showTasks).toBe(true);
    expect(SettingsSchema.parse({ desktopPet: { showTasks: false } }).desktopPet.showTasks).toBe(false);
  });

  it('anchors Qoduck bubble to the left and flips right near the left edge', () => {
    const workArea = { x: 0, y: 0, width: 1440, height: 900 };
    const compact = computePetWindowPlacement({
      anchorRightX: 1416,
      anchorBottomY: 876,
      spriteColWidth: 152,
      windowWidth: 152,
      windowHeight: 172,
      workArea,
    });
    expect(compact).toEqual({ x: 1264, y: 704, width: 152, height: 172, bubbleSide: 'left' });

    const expandedLeft = computePetWindowPlacement({
      anchorRightX: 1416,
      anchorBottomY: 876,
      spriteColWidth: 152,
      windowWidth: 540,
      windowHeight: 320,
      workArea,
    });
    expect(expandedLeft.bubbleSide).toBe('left');
    expect(expandedLeft.x + expandedLeft.width).toBe(1416);
    expect(expandedLeft.y + expandedLeft.height).toBe(876);

    // Drag Qoduck near the left screen edge: bubble flips to the right while keeping Qoduck's sprite pinned.
    const nearLeftEdge = computePetWindowPlacement({
      anchorRightX: 200,
      anchorBottomY: 600,
      spriteColWidth: 152,
      windowWidth: 540,
      windowHeight: 260,
      workArea,
    });
    expect(nearLeftEdge.bubbleSide).toBe('right');
    expect(nearLeftEdge.x).toBe(200 - 152);
    expect(nearLeftEdge.y + nearLeftEdge.height).toBe(600);
  });

  it('pointer reaction radius matches sprite diameter, triggers onPet hit, and ignores far cursor', () => {
    // 100% size (128px): radius = 128px
    expect(petPointerSample(129, 0, 128)).toMatchObject({ withinRadius: false, onPet: false, direction: null });
    expect(petPointerSample(80, 0, 128)).toMatchObject({ withinRadius: true, onPet: false, direction: 4 });
    expect(petPointerSample(-80, 0, 128)).toMatchObject({ withinRadius: true, onPet: false, direction: 12 });
    expect(petPointerSample(0, -80, 128)).toMatchObject({ withinRadius: true, onPet: false, direction: 0 });
    expect(petPointerSample(0, 80, 128)).toMatchObject({ withinRadius: true, onPet: false, direction: 8 });
    // Directly on Qoduck triggers hover jump
    expect(petPointerSample(10, -10, 128)).toMatchObject({ withinRadius: true, onPet: true, direction: null });
    // Scales with sizePercent (150% -> 192px)
    expect(petPointerSample(160, 0, 192)).toMatchObject({ withinRadius: true, onPet: false, direction: 4 });
  });
});
