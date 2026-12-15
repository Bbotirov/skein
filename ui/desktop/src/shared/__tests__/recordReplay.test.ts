import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  RECORDING_CANCELLED_MESSAGE,
  RECORDING_DONE_MESSAGE,
  buildRecordedEvent,
  draftSkillFromRecording,
  formatRecordingElapsed,
  helperRawToRecorded,
  normalizeRecordingOptions,
  remainingRecordingSeconds,
  summarizeRecordedEvents,
  toToolEndReason,
  type RecordedEvent,
  type RecordingContinuePayload,
} from '../recordReplay';
import { RecordReplayHost } from '../../qoderBridge/recordReplayHost';

describe('S22c-H record & replay: options, timers and event formats', () => {
  it('defaults max_duration_seconds to 1800 and screenshot_mode to off', () => {
    expect(normalizeRecordingOptions({})).toEqual({ maxDurationSeconds: 1800, screenshotMode: 'off' });
    expect(normalizeRecordingOptions({ max_duration_seconds: 60, screenshot_mode: 'window_changes' })).toEqual({
      maxDurationSeconds: 60,
      screenshotMode: 'window_changes',
    });
    expect(normalizeRecordingOptions({ max_duration_seconds: 1, screenshot_mode: 'interaction_settled' }).maxDurationSeconds).toBe(1);
  });

  it('rejects out-of-range durations and unknown screenshot modes', () => {
    expect(() => normalizeRecordingOptions({ max_duration_seconds: 0 })).toThrow(/between 1 and 3600/);
    expect(() => normalizeRecordingOptions({ max_duration_seconds: 3601 })).toThrow(/between 1 and 3600/);
    expect(() => normalizeRecordingOptions({ max_duration_seconds: 1.5 })).toThrow(/integer/);
    expect(() => normalizeRecordingOptions({ screenshot_mode: 'always' })).toThrow(/screenshot_mode/);
  });

  it('maps end reasons for tool status and computes timer labels', () => {
    expect(toToolEndReason('max_duration')).toBe('maxDuration');
    expect(toToolEndReason('stopped')).toBe('stopped');
    expect(toToolEndReason('cancelled')).toBe('cancelled');
    expect(remainingRecordingSeconds(null, 1800, 0)).toBe(1800);
    const started = '2026-12-15T10:00:00.000Z';
    expect(remainingRecordingSeconds(started, 1800, Date.parse('2026-12-15T10:00:30.000Z'))).toBe(1770);
    expect(remainingRecordingSeconds(started, 5, Date.parse('2026-12-15T10:00:10.000Z'))).toBe(0);
    expect(formatRecordingElapsed(started, Date.parse('2026-12-15T10:01:05.000Z'))).toBe('01:05');
    expect(formatRecordingElapsed(null)).toBe('00:00');
  });

  it('builds window, click, drag, text and shortcut events with UIA context', () => {
    const ctx = { windowTitle: 'Invoice form', processName: 'app', focusedElement: 'Amount' };
    expect(buildRecordedEvent({ kind: 'window.changed', title: 'Invoice form', hwnd: 42 }, 1, '2026-12-15T10:00:00.000Z', ctx)).toEqual({
      seq: 1,
      ts: '2026-12-15T10:00:00.000Z',
      kind: 'window.changed',
      title: 'Invoice form',
      hwnd: 42,
      windowTitle: 'Invoice form',
      processName: 'app',
      focusedElement: 'Amount',
    });
    expect(buildRecordedEvent({ kind: 'mouse.click', x: 10.4, y: '20', button: 'right' }, 2, 't', ctx)).toMatchObject({
      kind: 'mouse.click',
      x: 10,
      y: 20,
      button: 'right',
      focusedElement: 'Amount',
    });
    expect(buildRecordedEvent({ kind: 'mouse.drag', from: { x: 1, y: 2 }, to: { x: 30, y: 40 } }, 3, 't')).toMatchObject({
      kind: 'mouse.drag',
      from: { x: 1, y: 2 },
      to: { x: 30, y: 40 },
      button: 'left',
    });
    expect(buildRecordedEvent({ kind: 'keyboard.text_input', text: 'hello' }, 4, 't')).toMatchObject({ text: 'hello' });
    expect(buildRecordedEvent({ kind: 'keyboard.shortcut', keys: 'Ctrl+S' }, 5, 't')).toMatchObject({ keys: 'Ctrl+S' });
    expect(buildRecordedEvent({ kind: 'window.changed' }, 6, 't')).toBeNull();
    expect(buildRecordedEvent({ kind: 'keyboard.text_input', text: '' }, 7, 't')).toBeNull();
    expect(buildRecordedEvent({ kind: 'nope' }, 8, 't')).toBeNull();
    expect(buildRecordedEvent({ kind: 'mouse.click', x: 5, y: 6, button: 'weird' }, 9, 't')?.button).toBe('left');
  });

  it('turns raw helper input into shortcuts and buffered text input', () => {
    const state = { pendingText: '' };
    const out = helperRawToRecorded(
      [
        { type: 'key', vk: 0x41, down: true, shift: true }, // A
        { type: 'key', vk: 0x41, down: true }, // a
        { type: 'key', vk: 0x20, down: true }, // space
        { type: 'key', vk: 0x42, down: true, shift: true }, // B
        { type: 'key', vk: 0x11, down: true }, // Ctrl modifier alone: ignored
        { type: 'key', vk: 0x53, down: true, ctrl: true }, // Ctrl+S flushes text
        { type: 'mouse', action: 'click', x: 100, y: 200, button: 'left' },
        { type: 'mouse', action: 'drag', x1: 1, y1: 2, x2: 9, y2: 8, button: 'left' },
      ],
      state,
    );
    expect(out).toEqual([
      { kind: 'keyboard.text_input', text: 'Aa B' },
      { kind: 'keyboard.shortcut', keys: 'Ctrl+S' },
      { kind: 'mouse.click', x: 100, y: 200, button: 'left' },
      { kind: 'mouse.drag', from: { x: 1, y: 2 }, to: { x: 9, y: 8 }, button: 'left' },
    ]);
    expect(state.pendingText).toBe('');
    expect(helperRawToRecorded([{ type: 'key', vk: 0x0d, down: true }], { pendingText: 'hi' })).toEqual([
      { kind: 'keyboard.text_input', text: 'hi\n' },
    ]);
  });

  it('summarizes events and drafts a SKILL.md from them', () => {
    const events: RecordedEvent[] = [
      { seq: 1, ts: '2026-12-15T10:00:00.000Z', kind: 'window.changed', title: 'Invoices', windowTitle: 'Invoices' },
      { seq: 2, ts: '2026-12-15T10:00:03.000Z', kind: 'mouse.click', x: 10, y: 20, button: 'left', windowTitle: 'Invoices', focusedElement: 'New invoice' },
      { seq: 3, ts: '2026-12-15T10:00:05.000Z', kind: 'keyboard.text_input', text: 'INV-1', windowTitle: 'Invoices' },
      { seq: 4, ts: '2026-12-15T10:00:06.000Z', kind: 'keyboard.shortcut', keys: 'Ctrl+S', windowTitle: 'Invoices' },
    ];
    const summary = summarizeRecordedEvents(events);
    expect(summary.events).toBe(4);
    expect(summary.counts['mouse.click']).toBe(1);
    expect(summary.durationMs).toBe(6000);
    expect(summary.steps[0]).toContain('Switch to window "Invoices"');
    expect(summary.steps[1]).toContain('on New invoice');
    const draft = draftSkillFromRecording('rec-1', events, 'Create invoices');
    expect(draft.name).toBe('create-invoices');
    expect(draft.description).toContain('4 recorded step(s)');
    expect(draft.body).toContain('## Steps');
    expect(draft.body).toContain('Press Ctrl+S');
  });
});

describe('S22c-H RecordReplayHost: artifacts, control endpoint, end reasons', () => {
  const dirs: string[] = [];
  const hosts: RecordReplayHost[] = [];
  const tmp = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-rec-'));
    dirs.push(d);
    return d;
  };
  afterEach(async () => {
    for (const h of hosts.splice(0)) await h.dispose().catch(() => undefined);
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  async function post(url: string, token: string, route: string, body: unknown) {
    const resp = await fetch(`${url}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Skein-Token': token },
      body: JSON.stringify(body),
    });
    return { status: resp.status, json: (await resp.json()) as Record<string, unknown> };
  }

  it('start → controlled events → stop writes events.jsonl and session.json with endReason', async () => {
    const dataDir = tmp();
    const continued: RecordingContinuePayload[] = [];
    const skills: unknown[] = [];
    const host = new RecordReplayHost({
      dataDir,
      isE2E: true,
      skipHookProcess: true,
      createSkill: (input) => {
        skills.push(input);
        return { slug: 'from-recording', ...input };
      },
      onContinue: (p) => continued.push(p),
      getOwnerSessionId: () => 'session-1',
    });
    hosts.push(host);
    const { url, token } = await host.ensureStarted();
    expect((await post(url, token, '/mcp/status', {})).json.isRecording).toBe(false);
    expect((await post(url, 'wrong-token', '/mcp/status', {})).status).toBe(403);
    const started = (await post(url, token, '/mcp/start', { max_duration_seconds: 300, screenshot_mode: 'off' })).json;
    expect(started.isRecording).toBe(true);
    expect(started.recordingId).toMatch(/^rec-\d{8}-\d{6}-[0-9a-f]{4}$/);
    expect(started.sessionId).toBe('session-1');
    expect(String(started.eventsPath)).toMatch(/events\.jsonl$/);

    // A second start from the same owner returns the active status instead of restarting.
    const again = (await post(url, token, '/mcp/start', { max_duration_seconds: 10 })).json;
    expect(again.recordingId).toBe(started.recordingId);
    expect(again.maxDurationSeconds).toBe(300);

    const events = [
      { kind: 'window.changed', title: 'Invoices', processName: 'demo', focusedElement: 'New invoice' },
      { kind: 'mouse.click', x: 12, y: 34, button: 'left' },
      { kind: 'mouse.drag', from: { x: 1, y: 2 }, to: { x: 30, y: 40 } },
      { kind: 'keyboard.text_input', text: 'INV-7' },
      { kind: 'keyboard.shortcut', keys: 'Ctrl+S' },
    ];
    for (const ev of events) {
      const r = await post(url, token, '/control/event', ev);
      expect(r.json.ok).toBe(true);
    }
    // Unknown events are ignored, not fatal.
    expect((await post(url, token, '/control/event', { kind: 'unknown' })).json.event).toBeNull();

    const status = (await post(url, token, '/mcp/status', {})).json;
    expect(status.eventCount).toBe(5);

    const stopped = (await post(url, token, '/mcp/stop', {})).json;
    expect(stopped.isRecording).toBe(false);
    expect(stopped.endReason).toBe('stopped');
    expect(continued.length).toBe(0); // tool-stopped: the agent is still in its turn

    const dir = String(started.sessionDirectoryPath);
    const session = JSON.parse(fs.readFileSync(path.join(dir, 'session.json'), 'utf8'));
    expect(session.version).toBe(1);
    expect(session.id).toBe(started.recordingId);
    expect(session.endReason).toBe('stopped');
    expect(session.eventCount).toBe(5);
    expect(session.eventsPath).toBe('events.jsonl');
    expect(session.sessionId).toBe('session-1');
    const lines = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(lines.map((e) => e.kind)).toEqual(events.map((e) => e.kind));
    expect(lines[0]).toMatchObject({ seq: 1, kind: 'window.changed', title: 'Invoices', focusedElement: 'New invoice' });
    expect(lines[1]).toMatchObject({ seq: 2, x: 12, y: 34, windowTitle: 'Invoices', focusedElement: 'New invoice' });
    expect(lines[3]).toMatchObject({ text: 'INV-7' });
    expect(lines[4]).toMatchObject({ keys: 'Ctrl+S' });

    const created = (await post(url, token, '/mcp/create-skill', {
      name: 'invoice-flow',
      description: 'Create an invoice from the recorded steps',
      body: '# Invoice flow\n1. Open invoices\n2. Save',
    })).json;
    expect(created.ok).toBe(true);
    expect(skills.length).toBe(1);
    expect((skills[0] as { name: string }).name).toBe('invoice-flow');
  });

  it('bar stop keeps the recording and sends «I\'m done recording.»; discard sends the cancellation message', async () => {
    const dataDir = tmp();
    const continued: RecordingContinuePayload[] = [];
    const host = new RecordReplayHost({
      dataDir,
      skipHookProcess: true,
      isE2E: true,
      createSkill: () => ({}),
      onContinue: (p) => continued.push(p),
      getOwnerSessionId: () => 'session-9',
    });
    hosts.push(host);
    await host.ensureStarted();
    host.start({ max_duration_seconds: 300 });
    await host.handleControlEvent({ kind: 'mouse.click', x: 1, y: 2 });
    const kept = await host.stop('stopped', true);
    expect(kept.isRecording).toBe(false);
    expect(continued[0]).toMatchObject({ sessionId: 'session-9', message: RECORDING_DONE_MESSAGE, mode: 'kept' });
    expect(JSON.parse(fs.readFileSync(String(kept.metadataPath), 'utf8')).endReason).toBe('stopped');

    host.start({});
    await host.handleControlEvent({ kind: 'keyboard.text_input', text: 'secret-free' });
    const cancelled = await host.stop('cancelled', true);
    expect(continued[1]).toMatchObject({ sessionId: 'session-9', message: RECORDING_CANCELLED_MESSAGE, mode: 'cancelled' });
    const meta = JSON.parse(fs.readFileSync(String(cancelled.metadataPath), 'utf8'));
    expect(meta.endReason).toBe('cancelled');
    expect(cancelled.endReason).toBe('cancelled');
  });

  it('conflict: another session cannot replace an active recording; timer ends with max_duration', async () => {
    const dataDir = tmp();
    const continued: RecordingContinuePayload[] = [];
    let owner = 'session-a';
    const host = new RecordReplayHost({
      dataDir,
      skipHookProcess: true,
      isE2E: true,
      createSkill: () => ({}),
      onContinue: (p) => continued.push(p),
      getOwnerSessionId: () => owner,
    });
    hosts.push(host);
    await host.ensureStarted();
    const first = host.start({ max_duration_seconds: 1 });
    owner = 'session-b';
    const conflict = host.start({ max_duration_seconds: 60 });
    expect(conflict.conflict).toBe(true);
    expect(conflict.isRecording).toBe(false);
    expect(conflict.recordingId).toBe(first.recordingId);
    const deadline = Date.now() + 4000;
    let last = host.status();
    while (Date.now() < deadline && last.isRecording) {
      await new Promise((r) => setTimeout(r, 100));
      last = host.status();
    }
    expect(last.isRecording).toBe(false);
    expect(last.endReason).toBe('maxDuration');
    expect(continued).toHaveLength(1);
    expect(continued[0].message).toBe(RECORDING_DONE_MESSAGE);
    const meta = JSON.parse(fs.readFileSync(String(last.metadataPath), 'utf8'));
    expect(meta.endReason).toBe('max_duration');
  });

  it('interaction_settled screenshots are saved beside events.jsonl and referenced by name', async () => {
    const dataDir = tmp();
    const saved: string[] = [];
    const host = new RecordReplayHost({
      dataDir,
      skipHookProcess: true,
      isE2E: true,
      createSkill: () => ({}),
      getOwnerSessionId: () => 'session-shot',
      captureScreen: async (dir, fileName) => {
        fs.writeFileSync(path.join(dir, fileName), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
        saved.push(fileName);
        return true;
      },
    });
    hosts.push(host);
    await host.ensureStarted();
    host.start({ max_duration_seconds: 60, screenshot_mode: 'interaction_settled' });
    await host.handleControlEvent({ kind: 'mouse.click', x: 5, y: 5 });
    await host.handleControlEvent({ kind: 'window.changed', title: 'Next' });
    const done = await host.stop('stopped', false);
    const lines = fs.readFileSync(String(done.eventsPath), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(lines[0].screenshot).toBe('shot-0001.png');
    expect(lines[1].screenshot).toBeUndefined();
    expect(saved).toEqual(['shot-0001.png']);
    const meta = JSON.parse(fs.readFileSync(String(done.metadataPath), 'utf8'));
    expect(meta.screenshots).toEqual(['shot-0001.png']);
  });
});
