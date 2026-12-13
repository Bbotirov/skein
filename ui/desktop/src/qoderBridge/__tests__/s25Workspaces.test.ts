import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { QoderUiStore } from '../uiStore';

const dirs: string[] = [];
const fresh = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's25-ws-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('S25 workspace CRUD', () => {
  it('renames and recolors, keeps the folder, persists, and validates input', () => {
    const dir = fresh();
    const store = new QoderUiStore(dir);
    const ws = store.addWorkspace({ name: 'proj', path: dir, icon: 'folder', color: '#E6CE6A', indexed: false });
    const updated = store.updateWorkspace(ws.id, { name: '  My   project ', color: '#3B81E9' });
    expect(updated).toMatchObject({ id: ws.id, name: 'My project', color: '#3B81E9', path: dir });
    expect(new QoderUiStore(dir).listWorkspaces().find((w) => w.id === ws.id)?.name).toBe('My project');
    expect(() => store.updateWorkspace(ws.id, { name: '   ' })).toThrow(/1–80/);
    expect(() => store.updateWorkspace(ws.id, { color: 'red; background:url(x)' })).toThrow(/#RRGGBB/);
    expect(() => store.updateWorkspace('nope', { name: 'x' })).toThrow(/Unknown workspace/);
    expect(store.removeWorkspace(ws.id)).toBe(true);
    expect(fs.existsSync(dir)).toBe(true);
    expect(store.listWorkspaces().some((w) => w.id === ws.id)).toBe(false);
  });
});
