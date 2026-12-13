import fs from 'node:fs';
import path from 'node:path';
import type { MessageAttachment } from '../shared/chat';

export const FOLDER_MANIFEST_LIMIT = 500;
const SKIPPED_DIRS = new Set(['.git', 'node_modules']);

export interface FolderManifest {
  files: Array<{ rel: string; size: number }>;
  fileCount: number;
  totalSize: number;
  truncated: boolean;
}

/** Breadth-first listing of a folder, skipping .git and node_modules, capped at `limit` files. */
export function buildFolderManifest(dir: string, limit = FOLDER_MANIFEST_LIMIT): FolderManifest {
  const files: FolderManifest['files'] = [];
  let totalSize = 0;
  let truncated = false;
  const queue: string[] = [''];
  while (queue.length > 0) {
    const rel = queue.shift()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIPPED_DIRS.has(e.name)) queue.push(childRel);
        continue;
      }
      if (!e.isFile()) continue;
      if (files.length >= limit) {
        truncated = true;
        break;
      }
      let size: number;
      try {
        size = fs.statSync(path.join(dir, childRel)).size;
      } catch {
        size = 0;
      }
      files.push({ rel: childRel, size });
      totalSize += size;
    }
    if (truncated) break;
  }
  return { files, fileCount: files.length, totalSize, truncated };
}

export function manifestText(dir: string, m: FolderManifest): string {
  const lines = m.files.map((f) => `${f.rel} (${f.size} B)`);
  const head = `Folder ${dir}: ${m.fileCount}${m.truncated ? `+ (listing stops at ${FOLDER_MANIFEST_LIMIT})` : ''} files; .git and node_modules skipped.`;
  return [head, ...lines].join('\n');
}

export function folderAttachment(dir: string, limit = FOLDER_MANIFEST_LIMIT): MessageAttachment {
  const abs = path.resolve(dir);
  const st = fs.statSync(abs);
  if (!st.isDirectory()) throw new Error(`${abs} is not a folder`);
  const m = buildFolderManifest(abs, limit);
  return {
    id: `folder-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: path.basename(abs) || abs,
    kind: 'folder',
    path: abs,
    fileCount: m.fileCount,
    truncated: m.truncated,
    contextText: manifestText(abs, m),
  };
}
