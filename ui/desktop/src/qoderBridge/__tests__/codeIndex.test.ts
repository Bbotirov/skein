import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildFtsQuery,
  indexStatus,
  indexWorkspace,
  openIndex,
  scanSecrets,
  searchIndex,
} from '../../../resources/mcp-servers/code-index-core.mjs';

describe('code-index core (SQLite FTS5 + BM25)', () => {
  const dirs: string[] = [];
  const opened: Array<{ db: { close: () => void } }> = [];
  const mkTmp = (): string => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-ci-'));
    dirs.push(d);
    return d;
  };
  afterEach(() => {
    for (const i of opened.splice(0)) i.db.close();
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  it('finds a marker with path:line, ignores node_modules/.git/binaries, and reindexes incrementally', () => {
    const root = mkTmp();
    const dataDir = mkTmp();
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export const x = 1;\n// SKEIN_UNIT_MARKER_31 here\n');
    fs.mkdirSync(path.join(root, 'node_modules', 'pkg'), { recursive: true });
    fs.writeFileSync(path.join(root, 'node_modules', 'pkg', 'index.js'), 'SKEIN_UNIT_MARKER_31');
    fs.mkdirSync(path.join(root, '.git'), { recursive: true });
    fs.writeFileSync(path.join(root, '.git', 'HEAD'), 'SKEIN_UNIT_MARKER_31');
    fs.writeFileSync(path.join(root, 'blob.bin'), Buffer.from([0, 1, 2, 83, 75, 69, 73, 78]));
    fs.writeFileSync(path.join(root, 'big.txt'), `SKEIN_UNIT_MARKER_31 ${'x'.repeat(1024 * 1024 + 10)}`);

    const index = openIndex(dataDir, root);
    opened.push(index);
    const first = indexWorkspace(index);
    expect(first.added).toBe(1);
    expect(index.dbPath.startsWith(path.join(dataDir, 'code-index'))).toBe(true);

    const hits = searchIndex(index, 'SKEIN_UNIT_MARKER_31');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ path: 'src/a.ts', line: 2 });
    expect(hits[0].snippet).toContain('SKEIN_UNIT_MARKER_31');

    expect(indexWorkspace(index)).toMatchObject({ added: 0, updated: 0, removed: 0 });

    const later = new Date(Date.now() + 5000);
    fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export const renamedSymbolXyz = 2;\n');
    fs.utimesSync(path.join(root, 'src', 'a.ts'), later, later);
    fs.writeFileSync(path.join(root, 'src', 'b.py'), 'def handler():\n    return "SKEIN_UNIT_MARKER_31"\n');
    const second = indexWorkspace(index);
    expect(second).toMatchObject({ added: 1, updated: 1 });
    expect(searchIndex(index, 'SKEIN_UNIT_MARKER_31')).toEqual([
      expect.objectContaining({ path: 'src/b.py', line: 2 }),
    ]);
    expect(searchIndex(index, 'renamedSym*')[0]?.path).toBe('src/a.ts');

    fs.rmSync(path.join(root, 'src', 'b.py'));
    expect(indexWorkspace(index).removed).toBe(1);
    expect(indexStatus(index).files).toBe(1);

    const full = indexWorkspace(index, { full: true });
    expect(full.added).toBe(1);
  });

  it('builds safe FTS queries and reports masked secret findings', () => {
    expect(buildFtsQuery('foo "bar" baz*')).toBe('"foo" "bar" "baz"*');
    expect(buildFtsQuery('  ')).toBe('');
    const root = mkTmp();
    const dataDir = mkTmp();
    fs.writeFileSync(path.join(root, 'cfg.js'), 'const api_key = "abcd1234efgh5678ijkl";\n');
    const index = openIndex(dataDir, root);
    opened.push(index);
    indexWorkspace(index);
    const findings = scanSecrets(index);
    expect(findings[0]).toMatchObject({ file: 'cfg.js', line: 1, rule: 'generic-secret-assignment' });
    expect(findings[0].preview).not.toContain('abcd1234efgh5678ijkl');
  });
});
