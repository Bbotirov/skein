import fs from 'node:fs';
import path from 'node:path';

/** File name → size and modification time. */
export type FolderScan = ReadonlyMap<string, string>;

const MAX_LISTED = 50;
/** Downloads in progress, Office lock files and hidden files. */
const TRANSIENT = /^(\.|~\$)|\.(crdownload|part|partial|download|tmp)$/i;

/** The files directly inside a folder; null when it cannot be read. */
export function scanFolder(folder: string): FolderScan | null {
  try {
    const scan = new Map<string, string>();
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isFile() || TRANSIENT.test(entry.name)) continue;
      const stat = fs.statSync(path.join(folder, entry.name), { throwIfNoEntry: false });
      if (stat) scan.set(entry.name, `${stat.size}:${stat.mtimeMs}`);
    }
    return scan;
  } catch {
    return null;
  }
}

export function changedFiles(before: FolderScan, after: FolderScan): string[] {
  return [...after].filter(([name, stamp]) => before.get(name) !== stamp).map(([name]) => name);
}

export function describeFiles(folder: string, files: string[]): string {
  const listed = files.slice(0, MAX_LISTED).map((name) => `- ${path.join(folder, name)}`);
  const rest = files.length - listed.length;
  return ['New or changed files:', ...listed, ...(rest > 0 ? [`…and ${rest} more in ${folder}`] : [])].join('\n');
}
