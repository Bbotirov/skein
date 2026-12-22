import { describe, expect, it } from 'vitest';
import {
  MAX_CHATS,
  newestChats,
  parseChats,
  previousChats,
  requestHistory,
  restoredMessages,
  storedMessages,
} from '../../../resources/browser-companion/extension/chatHistory.mjs';
import { createTurnRecorder } from '../../../resources/browser-companion/extension/turnRecorder.mjs';

const chat = (id: string, updatedAt: number) => ({ id, title: id, updatedAt, messages: [{ role: 'user', text: id }] });

describe('side panel chats', () => {
  it('limits cross-chat memory to three other chats and forgets deleted conversations', () => {
    const chats = [chat('old', 1), chat('two', 2), chat('three', 3), chat('four', 4), chat('current', 5)];
    const recalled = previousChats(chats, 'current');
    expect(recalled).toContain('two');
    expect(recalled).not.toContain('old');
    expect(recalled).not.toContain('current');
    expect(previousChats(chats.slice(3), 'current')).not.toContain('three');
    expect(previousChats([], 'current')).toBe('');
  });

  it('remembers actions across reload without recording typed values or tool errors', () => {
    const tools = [{ name: 'connector_type', status: 'end', detail: 'private' }];
    const saved = storedMessages([{ role: 'assistant', text: '', tools }]);
    expect(JSON.stringify(saved)).not.toContain('private');
    expect(requestHistory(restoredMessages(saved))[0].content).toContain('connector_type completed');
  });

  it('tells the model about earlier texts only', () => {
    expect(
      requestHistory([
        { role: 'user', text: 'hi' },
        { role: 'assistant', text: '  ' },
        { role: 'assistant', text: 'hello', error: 'cut off' },
      ]),
    ).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello' },
    ]);
  });

  it('keeps a partial answer together with its error across a reload', () => {
    const stored = storedMessages([
      { role: 'user', text: 'go' },
      { role: 'assistant', text: 'half of', error: 'connection lost' },
      { role: 'assistant', text: '' },
      { role: 'assistant', text: '', stopped: true },
    ]);
    expect(stored).toHaveLength(3);
    expect(restoredMessages(stored).map((m) => [m.text, m.status])).toEqual([
      ['go', 'done'],
      ['half of', 'error'],
      ['', 'aborted'],
    ]);
  });

  it('drops the oldest chats, not the newest, over the limit', () => {
    const chats = Array.from({ length: MAX_CHATS + 5 }, (_, i) => chat(`c${i}`, i));
    const kept = newestChats(chats);
    expect(kept).toHaveLength(MAX_CHATS);
    expect(kept[0].id).toBe(`c${MAX_CHATS + 4}`);
    expect(chats[0].id).toBe('c0');
  });

  it('survives damaged storage', () => {
    expect(parseChats('nope')).toEqual([]);
    const chats = parseChats([null, { id: 1 }, { id: 'empty', messages: [] }, { id: 'ok', messages: [null, { role: 'user', text: 'x' }] }], 7);
    expect(chats.map((c) => [c.id, c.updatedAt, c.messages.length])).toEqual([['ok', 7, 1]]);
  });
});

describe('turn recorder', () => {
  it('joins the text and numbers every event', () => {
    const recorder = createTurnRecorder();
    recorder.record('r', { type: 'started' });
    recorder.record('r', { type: 'delta', text: 'Hel' });
    expect(recorder.record('r', { type: 'delta', text: 'lo' })).toBe(3);
    recorder.record('r', { type: 'done' });
    expect(recorder.replay('r')).toEqual({ seq: 4, events: [{ type: 'started' }, { type: 'delta', text: 'Hello' }, { type: 'done' }] });
  });

  it('does not change a replay that was already handed out', () => {
    const recorder = createTurnRecorder();
    recorder.record('r', { type: 'delta', text: 'a' });
    const replay = recorder.replay('r');
    recorder.record('r', { type: 'delta', text: 'b' });
    expect(replay?.events).toEqual([{ type: 'delta', text: 'a' }]);
  });

  it('forgets the turns that have been quiet the longest', () => {
    const recorder = createTurnRecorder();
    for (const id of ['a', 'b', 'c', 'd', 'e']) recorder.record(id, { type: 'started' });
    recorder.record('a', { type: 'delta', text: 'x' });
    recorder.record('f', { type: 'started' });
    expect(recorder.replay('b')).toBeNull();
    expect(recorder.replay('a')?.seq).toBe(2);
  });
});
