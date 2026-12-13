/**
 * S25 reliability: "every setting has a consumer". A settings key is consumed when its name appears in
 * code outside the Settings UI, i18n and the schema. Keys still without a consumer are listed below
 * with the reason; the test fails on a new dead key and on a stale entry, so the lists only shrink.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../shared/settings';

const SRC = path.join(__dirname, '..', '..');

/** Schema-only keys: no control in the UI and no behaviour yet (out of scope: voice, mobile, remote, teams, S22 experiments). */
const SCHEMA_ONLY = [
  'schemaVersion',
  'general.vimMode',
  'model.effortValues',
  'model.contextWindowMarks',
  'inAppBrowser.useForTerminalLinks',
  'voice.inputEnabled',
  'voice.inputDevice',
  'voice.recognitionPolish',
  'voice.voiceprintRecognition',
  'voice.sendAutomatically',
  'voice.hotwords',
  'voice.live.voiceprintRecognition',
  'voice.live.screenContext',
  'voice.recordingNotes.limitMin',
  'git.alwaysForcePush',
  'remoteDevices.allowConnections',
  'mobile.remoteControl',
  'experiments.recoverableSideTasks',
  'experiments.multiLevelDelegation',
  'experiments.responseAnnotations',
  'experiments.workspaceActions',
  'experiments.recordingNote',
  'experiments.voiceDiscussion',
  'agentTeams',
];

/** Keys that have a control but no consumer yet; each is fixed (wired or hidden) in S25 J-P1 / parity. */
const PENDING_UI_WITHOUT_CONSUMER = [
  'profile.avatarId',
  'general.privacy.dataSharing',
  'general.localData.dataLocation',
  'general.newTaskFileLocation',
  'appearance.terminalTheme',
  'appearance.fileIcons',
  'myAttention.myTasks',
  'autoMemoryEnabled',
  'autoMemoryUserScopeEnabled',
  'worktrees.fetchUpstream',
  'worktrees.autoDelete',
  'security.scan.staticCheckEnabled',
  'security.scan.lightweightScanEnabled',
  'security.scan.deepScanEnabled',
];

/** taskRuntime keys of the parity matrix (UI or hide in S25 item 12). */
const PENDING_TASK_RUNTIME = [
  'taskRuntime.slashCommandDisplay',
  'taskRuntime.promptSuggestions',
  'taskRuntime.defaultArtifactLocation',
  'taskRuntime.homeScreenGame',
  'taskRuntime.skillEvolutionSuggestions',
  'taskRuntime.taskMonitor.defaultVisibility',
];

function leaves(o: unknown, p: string[] = []): string[][] {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return [p];
  const entries = Object.entries(o as Record<string, unknown>);
  if (entries.length === 0) return [p];
  return entries.flatMap(([k, v]) => leaves(v, [...p, k]));
}

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' || e.name === 'node_modules' ? [] : sourceFiles(abs);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [abs] : [];
  });
}

const read = (f: string) => fs.readFileSync(f, 'utf8');

describe('settings consumers', () => {
  const all = sourceFiles(SRC);
  const consumerText = all
    .filter((f) => !/[\\/]renderer[\\/]settings[\\/]|[\\/]i18n[\\/]|[\\/]shared[\\/]settings\.ts$/.test(f))
    .map(read)
    .join('\n');
  const uiText = all.filter((f) => /[\\/]renderer[\\/](settings|views)[\\/]/.test(f)).map(read).join('\n');
  const unconsumed = leaves(DEFAULT_SETTINGS)
    .map((p) => p.join('.'))
    .filter((k) => !new RegExp(`\\b${k.split('.').pop()}\\b`).test(consumerText));

  it('every setting is consumed, or listed with its reason (no new dead keys, no stale entries)', () => {
    expect(unconsumed.sort()).toEqual([...SCHEMA_ONLY, ...PENDING_UI_WITHOUT_CONSUMER, ...PENDING_TASK_RUNTIME].sort());
  });

  it('schema-only keys have no control in the UI', () => {
    const shown = SCHEMA_ONLY.filter((k) => k !== 'schemaVersion' && new RegExp(`[.'"\\[]${k.split('.').pop()}\\b`).test(uiText));
    expect(shown).toEqual([]);
  });
});

describe('IPC channels', () => {
  const preload = read(path.join(SRC, 'preload.ts'));
  const listened = [...preload.matchAll(/(?:subscribeQoder<[^>]*>\(|ipcRenderer\.on\()IPC_CHANNELS\.([A-Z_]+)/g)].map((m) => m[1]);
  const mainText = sourceFiles(SRC)
    .filter((f) => !/[\\/]renderer[\\/]|preload\.ts$|[\\/]shared[\\/]ipc\.ts$/.test(f))
    .map(read)
    .join('\n');

  it('every channel the renderer listens to has a sender in the main process', () => {
    expect(listened.length).toBeGreaterThan(10);
    expect(listened.filter((c) => !new RegExp(`IPC_CHANNELS\\.${c}\\b`).test(mainText))).toEqual([]);
  });
});
