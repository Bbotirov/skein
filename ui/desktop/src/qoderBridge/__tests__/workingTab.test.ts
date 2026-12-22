import { describe, expect, it } from 'vitest';
import {
  actionNotes,
  createWorkingTab,
  userIsWatching,
} from '../../../resources/browser-companion/extension/workingTab.mjs';

describe('working tab', () => {
  it('stays the target while the agent keeps working', () => {
    let time = 0;
    const tab = createWorkingTab({ ttlMs: 100, now: () => time });
    tab.use(7);
    time = 90;
    expect(tab.current()).toBe(7);
    time = 180;
    expect(tab.current()).toBe(7);
  });

  it('is dropped once the agent has been quiet for longer than the limit', () => {
    let time = 0;
    const tab = createWorkingTab({ ttlMs: 100, now: () => time });
    tab.use(7);
    time = 101;
    expect(tab.current()).toBe(0);
    time = 102;
    expect(tab.current()).toBe(0);
  });

  it('is forgotten only when its own tab closes', () => {
    const tab = createWorkingTab();
    tab.use(7);
    tab.forget(8);
    expect(tab.current()).toBe(7);
    tab.forget(7);
    expect(tab.current()).toBe(0);
    tab.use(9);
    tab.forget();
    expect(tab.current()).toBe(0);
  });
});

describe('userIsWatching', () => {
  it('allows bringing a tab forward only from the tab the user sees', () => {
    expect(userIsWatching(0, 3)).toBe(true);
    expect(userIsWatching(3, 3)).toBe(true);
    expect(userIsWatching(3, 4)).toBe(false);
    expect(userIsWatching(3, undefined)).toBe(false);
  });
});

describe('actionNotes', () => {
  it('says what a plain success would hide', () => {
    expect(actionNotes()).toEqual([]);
    expect(actionNotes({ moved: true })).toEqual([]);
    expect(actionNotes({ coveredBy: 'Cookie banner', moved: false })).toEqual([
      expect.stringContaining('"Cookie banner"'),
      expect.stringContaining('Nothing moved'),
    ]);
  });
});
