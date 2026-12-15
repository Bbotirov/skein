// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  addTabToScope,
  applyGroupChange,
  badgeColorForStatus,
  badgeForStatus,
  clearScope,
  emptyScope,
  forgetWindowGroup,
  groupForWindow,
  isForbiddenTabUrl,
  isTabInScope,
  pruneScope,
  recordWindowGroup,
  removeTabFromScope,
  sanitizeScope,
  scopeOriginOf,
  scopeTabIds,
  titleForStatus,
} from '../../../resources/browser-companion/extension/tabScopeCore.mjs';

describe('tabScopeCore (S23.1)', () => {
  it('sanitize: drops malformed tabs/groups and normalizes origins', () => {
    const cleaned = sanitizeScope({
      tabs: {
        5: { origin: 'agent' },
        7: { origin: 'user', clientId: 'skein-1' },
        9: { origin: 'weird' },
        '-1': { origin: 'agent' },
        abc: { origin: 'agent' },
        11: null,
        13: 'agent',
        15: { origin: 'agent', clientId: 42 },
      },
      groups: { 100: 3, 101: '4', 102: -1, 103: 'x', bad: 9, 104: null },
    });
    expect(Object.keys(cleaned.tabs).sort()).toEqual(['15', '5', '7', '9']);
    expect(cleaned.tabs[5]).toEqual({ origin: 'agent' });
    expect(cleaned.tabs[7]).toEqual({ origin: 'user', clientId: 'skein-1' });
    expect(cleaned.tabs[9]).toEqual({ origin: 'agent' });
    expect(cleaned.tabs[15]).toEqual({ origin: 'agent' });
    expect(cleaned.groups).toEqual({ 100: 3, 101: 4 });
    expect(sanitizeScope(null)).toEqual(emptyScope());
    expect(sanitizeScope({ tabs: [], groups: [] })).toEqual(emptyScope());
    expect(sanitizeScope('junk')).toEqual(emptyScope());
  });

  it('titleForStatus: idle/busy/attention titles and badges', () => {
    expect(titleForStatus('idle')).toBe('Skein');
    expect(titleForStatus('busy')).toBe('● Skein');
    expect(titleForStatus('attention')).toBe('! Skein');
    expect(titleForStatus('unknown')).toBe('Skein');
    expect(badgeForStatus('idle')).toBe('');
    expect(badgeForStatus('busy')).toBe('●');
    expect(badgeForStatus('attention')).toBe('!');
    expect(badgeColorForStatus('busy')).toBe('#73cd94');
    expect(badgeColorForStatus('attention')).toBe('#deaf43');
    expect(badgeColorForStatus('idle')).toBeNull();
  });

  it('isForbiddenTabUrl blocks internal pages, stores and non-http(s)', () => {
    const blocked = [
      '',
      null,
      'chrome://extensions',
      'chrome://settings',
      'edge://settings',
      'about:blank',
      'chrome-extension://abcdefghijklmnop/sidepanel.html',
      'file:///C:/secret.txt',
      'devtools://devtools/bundled/inspector.html',
      'javascript:alert(1)',
      'ftp://example.com/file',
      'https://chromewebstore.google.com/detail/foo',
      'https://chrome.google.com/webstore/category/extensions',
      'https://microsoftedge.microsoft.com/addons/detail/foo',
      'not a url',
    ];
    for (const url of blocked) expect(isForbiddenTabUrl(url), String(url)).toBe(true);
    const allowed = ['http://example.com', 'https://example.com/path?q=1', 'https://sub.chrome.google.com/', 'http://localhost:3000/'];
    for (const url of allowed) expect(isForbiddenTabUrl(url), url).toBe(false);
  });

  it('add/remove: first tab creates a group, next tab joins it, duplicates are ignored', () => {
    let state = emptyScope();
    const first = addTabToScope(state, 10, { origin: 'agent', windowId: 100 });
    expect(first.added).toBe(true);
    expect(first.action).toEqual({ kind: 'create', windowId: 100 });
    expect(first.state.tabs[10]).toEqual({ origin: 'agent' });
    expect(isTabInScope(first.state, 10)).toBe(true);
    expect(scopeOriginOf(first.state, 10)).toBe('agent');
    state = recordWindowGroup(first.state, 100, 77);
    expect(groupForWindow(state, 100)).toBe(77);
    expect(groupForWindow(state, 999)).toBeNull();

    const dup = addTabToScope(state, 10, { origin: 'user', windowId: 100 });
    expect(dup.added).toBe(false);
    expect(dup.existing).toBe(true);
    expect(dup.state).toEqual(state);
    expect(dup.action).toBeNull();

    const second = addTabToScope(state, 11, { origin: 'agent', windowId: 100 });
    expect(second.added).toBe(true);
    expect(second.action).toEqual({ kind: 'join', groupId: 77, windowId: 100 });
    expect(scopeTabIds(second.state).sort()).toEqual([10, 11]);

    const removed = removeTabFromScope(second.state, 10);
    expect(removed.removed).toBe(true);
    expect(scopeTabIds(removed.state)).toEqual([11]);
    expect(removeTabFromScope(removed.state, 10).removed).toBe(false);
    expect(forgetWindowGroup(removed.state, 100).groups).toEqual({});
  });

  it('clearScope returns every scoped tab id and resets state', () => {
    let state = addTabToScope(emptyScope(), 1, { windowId: 5 }).state;
    state = addTabToScope(state, 2, { windowId: 5 }).state;
    const cleared = clearScope(state);
    expect(cleared.tabIds.sort()).toEqual([1, 2]);
    expect(cleared.state).toEqual(emptyScope());
  });

  it('drag-in: a foreign tab dragged into the Skein group joins as user', () => {
    let state = recordWindowGroup(addTabToScope(emptyScope(), 1, { windowId: 100 }).state, 100, 77);
    const draggedIn = applyGroupChange(state, { tabId: 42, windowId: 100, groupId: 77, ownChange: false });
    expect(draggedIn.action).toBe('add');
    expect(draggedIn.origin).toBe('user');
    expect(draggedIn.state.tabs[42]).toEqual({ origin: 'user' });
    expect(isTabInScope(draggedIn.state, 1)).toBe(true);
    // Another window's group id does not match this window's Skein group.
    const otherWindow = applyGroupChange(state, { tabId: 43, windowId: 200, groupId: 77, ownChange: false });
    expect(otherWindow.action).toBe('ignore');
    const foreignGroup = applyGroupChange(state, { tabId: 44, windowId: 100, groupId: 88, ownChange: false });
    expect(foreignGroup.action).toBe('ignore');
    // An already scoped tab reported in the same group stays put.
    const stays = applyGroupChange(state, { tabId: 1, windowId: 100, groupId: 77, ownChange: false });
    expect(stays.action).toBe('ignore');
    expect(stays.state.tabs[1]).toEqual({ origin: 'agent' });
  });

  it('drag-out: dragging a scoped tab out (or into another group) removes it', () => {
    let state = recordWindowGroup(addTabToScope(emptyScope(), 1, { windowId: 100 }).state, 100, 77);
    state = addTabToScope(state, 2, { origin: 'agent', windowId: 100 }).state;
    const out = applyGroupChange(state, { tabId: 1, windowId: 100, groupId: -1, ownChange: false });
    expect(out.action).toBe('remove');
    expect(scopeTabIds(out.state)).toEqual([2]);
    const moved = applyGroupChange(state, { tabId: 2, windowId: 100, groupId: 88, ownChange: false });
    expect(moved.action).toBe('remove');
    expect(scopeTabIds(moved.state)).toEqual([1]);
  });

  it('re-entrance: the scope\'s own group updates are ignored', () => {
    const state = recordWindowGroup(addTabToScope(emptyScope(), 1, { windowId: 100 }).state, 100, 77);
    const ownOut = applyGroupChange(state, { tabId: 1, windowId: 100, groupId: -1, ownChange: true });
    expect(ownOut.action).toBe('ignore');
    expect(ownOut.state).toEqual(state);
    const ownIn = applyGroupChange(state, { tabId: 2, windowId: 100, groupId: 77, ownChange: true });
    expect(ownIn.action).toBe('ignore');
    expect(ownIn.state).toEqual(state);
  });

  it('pruneScope removes tabs that are gone and groups for empty windows', () => {
    let state = addTabToScope(emptyScope(), 1, { windowId: 100 }).state;
    state = recordWindowGroup(state, 100, 77);
    state = addTabToScope(state, 2, { windowId: 200 }).state;
    state = recordWindowGroup(state, 200, 88);
    const pruned = pruneScope(state, [{ id: 1, windowId: 100 }, { id: 3, windowId: 100 }]);
    expect(pruned.removed).toEqual([2]);
    expect(scopeTabIds(pruned.state)).toEqual([1]);
    expect(pruned.state.groups).toEqual({ 100: 77 });
    const none = pruneScope(pruned.state, []);
    expect(none.removed).toEqual([1]);
    expect(none.state).toEqual(emptyScope());
  });
});
