import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildFolderManifest, folderAttachment } from '../folderAttach';
import { buildAttachmentPromptBlocks } from '../attachmentBlocks';
import { mergeAttachmentsWithLimits } from '../../shared/dnd';
import { evaluateFileAccess } from '../../shared/fileAccess';

function makeTree(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-folder-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.mkdirSync(path.join(root, 'node_modules', 'x'), { recursive: true });
  fs.writeFileSync(path.join(root, 'README.md'), 'hello');
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export {}');
  fs.writeFileSync(path.join(root, '.git', 'HEAD'), 'ref');
  fs.writeFileSync(path.join(root, 'node_modules', 'x', 'i.js'), '1');
  return root;
}

describe('folder attachments', () => {
  it('manifest skips .git and node_modules and reports sizes', () => {
    const m = buildFolderManifest(makeTree());
    expect(m.files.map((f) => f.rel)).toEqual(['README.md', 'src/a.ts']);
    expect(m.totalSize).toBe(5 + 9);
    expect(m.truncated).toBe(false);
  });

  it('caps the listing and marks it truncated', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-folder-cap-'));
    for (let i = 0; i < 12; i += 1) fs.writeFileSync(path.join(root, `f${String(i).padStart(2, '0')}.txt`), 'x');
    const m = buildFolderManifest(root, 10);
    expect(m.fileCount).toBe(10);
    expect(m.truncated).toBe(true);
  });

  it('becomes a read-only prompt section and passes the composer limits', () => {
    const root = makeTree();
    const att = folderAttachment(root);
    expect(att).toMatchObject({ kind: 'folder', fileCount: 2, path: root });
    const merged = mergeAttachmentsWithLimits([], [att]);
    expect(merged.added).toHaveLength(1);
    const { blocks } = buildAttachmentPromptBlocks('look', [att]);
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('Attached folders (read-only');
    expect(text).toContain('src/a.ts');
    expect(() => folderAttachment(path.join(root, 'README.md'))).toThrow(/not a folder/);
  });

  it('writing into an attached folder is refused, reading is allowed', () => {
    const root = makeTree();
    const policy = { cwd: path.join(os.tmpdir(), 'skein-proj'), mode: 'workspace' as const, readOnlyRoots: [root] };
    expect(evaluateFileAccess(policy, 'text_editor', { command: 'view', path: path.join(root, 'README.md') }, os.homedir()).allowed).toBe(true);
    expect(evaluateFileAccess(policy, 'write', { path: path.join(root, 'new.txt'), content: 'x' }, os.homedir()).allowed).toBe(false);
  });
});
