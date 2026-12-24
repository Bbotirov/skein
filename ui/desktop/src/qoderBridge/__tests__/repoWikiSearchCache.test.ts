// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RepoWikiHost } from '../repoWikiHost';

const base = path.join(process.cwd(), 'node_modules', '.cache', 'wiki-search-cache-test');
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(base, { recursive: true, force: true });
});

describe('RepoWikiHost search docs cache', () => {
  it('caches page markdown reads within TTL and invalidates on meta writes or TTL expiry', () => {
    let nowMs = 1_000_000;
    const dataDir = path.join(base, 'data');
    const host = new RepoWikiHost({
      dataDir,
      getWorkspaces: () => [],
      now: () => new Date(nowMs),
    });
    const slug = 'repo-one';
    const repoDir = path.join(dataDir, 'repoWiki', slug);
    fs.mkdirSync(path.join(repoDir, 'pages'), { recursive: true });
    fs.writeFileSync(
      path.join(repoDir, 'meta.json'),
      JSON.stringify({
        version: 1, slug, name: 'Repo One', path: 'C:/repo-one', pinned: false, autoUpdate: false,
        language: 'auto', modelId: '', lastGeneratedAt: '2026-01-01T00:00:00.000Z', lastBranch: 'main',
        pagesCount: 1, cardsCount: 0,
      }),
    );
    fs.writeFileSync(
      path.join(repoDir, 'pages.json'),
      JSON.stringify([{ id: 'p1', slug: 'intro', title: 'Intro page', order: 0, summary: 'intro summary' }]),
    );
    const pageMd = path.join(repoDir, 'pages', 'p1.md');
    fs.writeFileSync(pageMd, '# Intro\nhello wiki body');

    const origRead = fs.readFileSync;
    const countMdReads = (fn: () => void) => {
      let n = 0;
      const spy = vi.spyOn(fs, 'readFileSync').mockImplementation((...args: Parameters<typeof fs.readFileSync>) => {
        if (String(args[0]).endsWith('.md')) n += 1;
        return Reflect.apply(origRead, fs, args) as never;
      });
      try { fn(); } finally { spy.mockRestore(); }
      return n;
    };

    expect(countMdReads(() => host.docsForSearch())).toBe(1);
    // Within TTL -> zero page .md reads from disk
    expect(countMdReads(() => host.docsForSearch())).toBe(0);
    // After TTL -> re-reads from disk
    nowMs += 5_000;
    expect(countMdReads(() => host.docsForSearch())).toBe(1);
    // Host meta write invalidates immediately even before TTL expires
    nowMs += 100;
    host.togglePinRepo(slug);
    expect(countMdReads(() => host.docsForSearch())).toBe(1);
  });
});
