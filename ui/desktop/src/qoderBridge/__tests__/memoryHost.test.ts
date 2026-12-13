import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  deleteMemory,
  getMemory,
  listMemories,
  resolveMemoryDir,
  saveMemory,
  searchMemories,
} from '../memoryHost';

describe('qoderBridge/memoryHost', () => {
  const tempDirs: string[] = [];

  const mkTmp = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qoder-s16-mem-'));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('creates, edits, searches, and deletes global and project memories in UTF-8 no-BOM Goose format', () => {
    const gooseRoot = mkTmp();
    const dataDir = path.join(gooseRoot, 'data');
    const cwd = mkTmp();
    const opts = { gooseRoot, dataDir, cwd };

    const g1 = saveMemory(opts, {
      scope: 'global',
      title: 'Coding style',
      category: 'preferences',
      summary: 'Prefer TypeScript strict mode',
      content: 'Always use TypeScript strict mode and Vitest.',
      source: 'User preference',
    });
    expect(g1.source).toBe('User preference');
    const p1 = saveMemory(opts, {
      scope: 'project',
      title: 'Dev port',
      category: 'project_facts',
      summary: 'Local port 3001',
      content: 'Backend listens on port 3001.',
      cwd,
    });
    expect(p1.source).toBe('manual');

    const listedAll = listMemories(opts);
    expect(listedAll).toHaveLength(2);
    expect(listMemories(opts, 'global')).toHaveLength(1);
    expect(listMemories(opts, 'project')).toHaveLength(1);

    const projectFile = path.join(cwd, '.goose', 'memory', 'project_facts.txt');
    const rawBuf = fs.readFileSync(projectFile);
    expect(rawBuf[0] === 0xef && rawBuf[1] === 0xbb && rawBuf[2] === 0xbf).toBe(false);
    expect(rawBuf.toString('utf8')).toContain('Backend listens on port 3001.');

    // Edit existing entry in place
    const updated = saveMemory(opts, {
      slug: p1.slug,
      scope: 'project',
      title: 'Dev port updated',
      category: 'project_facts',
      summary: 'Local port 4002',
      content: 'Backend now listens on port 4002.',
      cwd,
    });
    expect(updated.slug).toBe(p1.slug);
    expect(getMemory(opts, p1.slug, 'project')?.content).toContain('4002');
    expect(listMemories(opts, 'project')).toHaveLength(1);

    // Search
    expect(searchMemories(opts, 'Vitest').map((m) => m.slug)).toEqual([g1.slug]);

    // Delete
    expect(deleteMemory(opts, g1.slug, 'global')).toBe(true);
    expect(listMemories(opts, 'global')).toHaveLength(0);
    expect(fs.existsSync(path.join(resolveMemoryDir('global', opts)!, 'preferences.txt'))).toBe(false);
  });

  it('parses native Goose memory files written by goose memory extension', () => {
    const gooseRoot = mkTmp();
    const dataDir = path.join(gooseRoot, 'data');
    const cwd = mkTmp();
    const nativeDir = path.join(cwd, '.goose', 'memory');
    fs.mkdirSync(nativeDir, { recursive: true });
    fs.writeFileSync(
      path.join(nativeDir, 'facts.txt'),
      '# stack config\nPort is 8080\n\n# db\nUses SQLite FTS5\n\n',
      'utf8',
    );

    const entries = listMemories({ gooseRoot, dataDir, cwd }, 'project');
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.content)).toEqual(
      expect.arrayContaining(['Port is 8080', 'Uses SQLite FTS5']),
    );
    expect(entries.every((e) => e.source === 'agent')).toBe(true);
  });
});
