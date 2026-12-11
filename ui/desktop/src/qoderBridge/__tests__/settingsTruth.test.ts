import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { contextPercentFromUsage } from '../../shared/chat';
import { gitPreferencesNote } from '../../shared/gitNote';
import { formatMessageTime, formatTurnTokens } from '../../shared/messageText';
import { existingGooseSessions } from '../searchHost';
import { createTurnStreamState, translateSessionUpdateToStreamEvents } from '../eventTranslator';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-truth-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('Settings → Git note', () => {
  it('is empty when nothing is set', () => {
    expect(gitPreferencesNote(undefined)).toBe('');
    expect(gitPreferencesNote({ branchPrefix: '  ', commitInstructions: '' })).toBe('');
  });
  it('carries the prefix and the commit instructions', () => {
    const note = gitPreferencesNote({ branchPrefix: 'bb/', commitInstructions: 'Use Conventional Commits' });
    expect(note).toContain('start its name with "bb/"');
    expect(note).toContain('Use Conventional Commits');
  });
});

describe('conversation display helpers', () => {
  it('formats HH:MM and rejects bad timestamps', () => {
    expect(formatMessageTime(new Date(2026, 11, 11, 9, 5).toISOString())).toBe('09:05');
    expect(formatMessageTime('nope')).toBe('');
    expect(formatMessageTime(undefined)).toBe('');
  });
  it('formats provider token usage and hides empty usage', () => {
    expect(formatTurnTokens({ inputTokens: 1234, outputTokens: 85 })).toBe('1.2k in · 85 out');
    expect(formatTurnTokens({ inputTokens: 25000, outputTokens: 0 })).toBe('25k in · 0 out');
    expect(formatTurnTokens({ inputTokens: 0, outputTokens: 0 })).toBe('');
    expect(formatTurnTokens(undefined)).toBe('');
  });
});

describe('context meter', () => {
  it('uses goose used/size and can go down', () => {
    expect(contextPercentFromUsage({ used: 10240, size: 128000 })).toBe(8);
    expect(contextPercentFromUsage({ used: 82, size: 128000 })).toBe(0);
    expect(contextPercentFromUsage({ used: 200000, size: 128000 })).toBe(100);
  });
  it('reports nothing without a window size', () => {
    expect(contextPercentFromUsage(undefined)).toBeNull();
    expect(contextPercentFromUsage({ used: 5, size: 0 })).toBeNull();
  });
  it('usage_update carries the context occupancy', () => {
    const { events } = translateSessionUpdateToStreamEvents('s', 'r', 'm', { sessionUpdate: 'usage_update', used: 1100, size: 128000 } as never, createTurnStreamState('g'));
    expect(events[0]).toMatchObject({ type: 'usage', context: { used: 1100, size: 128000 } });
  });
});

describe('empty sessions after /clear', () => {
  it('confirms only sessions goose still stores', () => {
    const file = path.join(tmp, 'sessions.db');
    const sqlite = (process as unknown as { getBuiltinModule: (id: string) => { DatabaseSync: new (f: string) => { exec: (s: string) => void; close: () => void } } }).getBuiltinModule('node:sqlite');
    const db = new sqlite.DatabaseSync(file);
    db.exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY, name TEXT, session_type TEXT NOT NULL DEFAULT 'user');
      INSERT INTO sessions (id, name) VALUES ('a', 'kept'); INSERT INTO sessions (id, name, session_type) VALUES ('sub', 'x', 'sub_agent');`);
    db.close();
    expect([...existingGooseSessions(file, ['a', 'gone', 'sub'])]).toEqual(['a']);
    expect(existingGooseSessions(path.join(tmp, 'missing.db'), ['a']).size).toBe(0);
    expect(existingGooseSessions(file, []).size).toBe(0);
  });
});
