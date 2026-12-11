import { describe, expect, it } from 'vitest';
import { attentionCount, badgeLabel, shouldNotify, TRAY_MENU, type AttentionSettings } from '../../shared/attention';
import { DEFAULT_SETTINGS } from '../../shared/settings';

function settings(patch: Partial<AttentionSettings['general']['notifications']> = {}, att: Partial<AttentionSettings['myAttention']> = {}): AttentionSettings {
  return {
    general: { notifications: { ...DEFAULT_SETTINGS.general.notifications, ...patch } },
    myAttention: { ...DEFAULT_SETTINGS.myAttention, ...att },
  };
}

describe('attention triggers', () => {
  it('defaults include automation and goal toggles', () => {
    expect(DEFAULT_SETTINGS.general.notifications.automationResult).toBe(true);
    expect(DEFAULT_SETTINGS.general.notifications.goalLimit).toBe(true);
  });

  it('turn completion respects focus mode', () => {
    expect(shouldNotify('turn', settings(), false)).toBe(true);
    expect(shouldNotify('turn', settings(), true)).toBe(false);
    expect(shouldNotify('turn', settings({ turnCompletion: 'always' }), true)).toBe(true);
    expect(shouldNotify('turn', settings({ turnCompletion: 'never' }), false)).toBe(false);
  });

  it('per-reason toggles switch notifications off', () => {
    expect(shouldNotify('approval', settings(), false)).toBe(true);
    expect(shouldNotify('approval', settings({ permissionRequest: false }), false)).toBe(false);
    expect(shouldNotify('ask_user', settings({ waitingForAnswer: false }), false)).toBe(false);
    expect(shouldNotify('automation', settings({ automationResult: false }), false)).toBe(false);
    expect(shouldNotify('goal', settings({ goalLimit: false }), false)).toBe(false);
    expect(shouldNotify('approval', settings(), true)).toBe(false);
  });

  it('My Attention is the master switch', () => {
    expect(shouldNotify('turn', settings({ turnCompletion: 'always' }, { enabled: false }), false)).toBe(false);
    expect(shouldNotify('approval', settings({}, { myNotifications: false }), false)).toBe(false);
  });
});

describe('attention badge', () => {
  const tasks = [
    { id: 'a', unread: true, archived: false, status: 'idle' },
    { id: 'b', unread: false, archived: false, status: 'waiting' },
    { id: 'c', unread: true, archived: true, status: 'idle' },
    { id: 'd', unread: false, archived: false, status: 'idle' },
  ];

  it('counts unread, waiting, approvals and questions once per task', () => {
    expect(attentionCount(tasks, ['a', 'd'], 'b')).toBe(3);
    expect(attentionCount(tasks, [], null)).toBe(2);
    expect(attentionCount([], [], null)).toBe(0);
  });

  it('label hides when disabled or empty and caps at 99+', () => {
    const on = DEFAULT_SETTINGS.myAttention;
    expect(badgeLabel(0, on)).toBeNull();
    expect(badgeLabel(3, on)).toBe('3');
    expect(badgeLabel(150, on)).toBe('99+');
    expect(badgeLabel(3, { ...on, showBadge: false })).toBeNull();
    expect(badgeLabel(3, { ...on, enabled: false })).toBeNull();
  });

  it('tray menu has Show/Hide, New Task and Quit', () => {
    expect(TRAY_MENU.map((i) => i.id)).toEqual(['toggle', 'new-task', 'quit']);
  });
});
