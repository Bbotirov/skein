// S25 J-P1: settings that used to do nothing now change behaviour.
import { describe, expect, it } from 'vitest';
import { attentionCount, shouldToastInApp } from '../../shared/attention';
import { xtermThemeFor } from '../components/TerminalPanel';

const ma = { enabled: true, showBadge: true, myNotifications: true, inAppNotifications: true, myTasks: true };

describe('dead settings wired (S25 J-P1)', () => {
  it('myTasks: unread tasks count only when on; approvals and questions always count', () => {
    const tasks = [
      { id: 'a', unread: true, archived: false, status: 'idle' },
      { id: 'b', unread: false, archived: false, status: 'waiting' },
    ];
    expect(attentionCount(tasks, ['c'], 'd')).toBe(4);
    expect(attentionCount(tasks, ['c'], 'd', false)).toBe(2);
  });

  it('inAppNotifications: toast only for a background task, only when on', () => {
    expect(shouldToastInApp(ma, false)).toBe(true);
    expect(shouldToastInApp(ma, true)).toBe(false);
    expect(shouldToastInApp({ ...ma, inAppNotifications: false }, false)).toBe(false);
    expect(shouldToastInApp({ ...ma, enabled: false }, false)).toBe(false);
  });

  it('terminalTheme: follow tracks the app mode, dark/light force it', () => {
    expect(xtermThemeFor('follow', 'light').background).toBe('#fafaf8');
    expect(xtermThemeFor('follow', 'dark').background).toBe('#141517');
    expect(xtermThemeFor('dark', 'light').background).toBe('#141517');
    expect(xtermThemeFor('light', 'dark').background).toBe('#fafaf8');
  });
});
