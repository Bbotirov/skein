import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AutomationRecord } from '../../shared/automations';
import { AutomationsHost } from '../automationsHost';

let root: string;
let inbox: string;
let runs: Array<{ prompt: string; trigger: string }>;
let duringRun: () => void;
let host: AutomationsHost;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-folder-auto-'));
  inbox = path.join(root, 'inbox');
  fs.mkdirSync(inbox);
  fs.writeFileSync(path.join(inbox, 'old.txt'), 'old');
  runs = [];
  duringRun = () => undefined;
  host = new AutomationsHost({
    dataDir: root,
    runner: async (auto: AutomationRecord, trigger) => {
      runs.push({ prompt: auto.prompt, trigger });
      duringRun();
      return { sessionId: 's1' };
    },
  });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const create = (watchPath: string | undefined) =>
  host.create({ name: 'Inbox', prompt: 'Sort it', scheduleType: 'folder', watchPath });
const tick = () => Promise.all(host.tick());
const put = (name: string, text = name) => fs.writeFileSync(path.join(inbox, name), text);

describe('folder automations', () => {
  it('needs an existing folder', () => {
    expect(() => create(undefined)).toThrow(/existing folder/);
    expect(() => create(path.join(root, 'missing'))).toThrow(/existing folder/);
  });

  it('runs once with the new file after it stops changing, not for files that were already there', async () => {
    const auto = create(inbox);
    expect(auto.nextRunAt).toBeNull();
    await tick();
    await tick();
    expect(runs).toHaveLength(0);
    put('report.pdf');
    await tick();
    expect(runs).toHaveLength(0);
    await tick();
    expect(runs).toEqual([{ trigger: 'folder', prompt: `Sort it\n\nNew or changed files:\n- ${path.join(inbox, 'report.pdf')}` }]);
    await tick();
    await tick();
    expect(runs).toHaveLength(1);
    expect(host.snapshot().automations[0].prompt).toBe('Sort it');
    expect(host.snapshot().history[0].trigger).toBe('folder');
  });

  it('waits for a file that is still being written and ignores partial downloads', async () => {
    create(inbox);
    await tick();
    put('movie.mp4.crdownload');
    put('big.zip', '1');
    await tick();
    put('big.zip', '12');
    await tick();
    expect(runs).toHaveLength(0);
    await tick();
    expect(runs).toHaveLength(1);
    expect(runs[0].prompt).toContain('big.zip');
    expect(runs[0].prompt).not.toContain('crdownload');
  });

  it('does not start again because of files its own run wrote', async () => {
    duringRun = () => put('summary.md');
    create(inbox);
    await tick();
    put('a.txt');
    await tick();
    await tick();
    expect(runs).toHaveLength(1);
    await tick();
    await tick();
    expect(runs).toHaveLength(1);
    put('b.txt');
    await tick();
    await tick();
    expect(runs).toHaveLength(2);
  });

  it('does nothing while paused', async () => {
    const auto = create(inbox);
    await tick();
    host.update(auto.id, { enabled: false });
    put('a.txt');
    await tick();
    host.update(auto.id, { enabled: true });
    await tick();
    await tick();
    expect(runs).toHaveLength(0);
  });
});
