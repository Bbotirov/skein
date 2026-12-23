import fs from 'node:fs';
import path from 'node:path';

/**
 * goose runs plugin hooks through `sh`. Git for Windows puts only `Git\\cmd` on PATH, so without its `bin`
 * no hook starts: no file checks before a tool, no Undo snapshot wait, no action log.
 */
export const gitShellDir = (
  searchPath: string,
  exists: (file: string) => boolean = fs.existsSync
): string | null => {
  if (process.platform !== 'win32') return null;
  const dirs = searchPath.split(path.delimiter).filter(Boolean);
  if (dirs.some((dir) => exists(path.join(dir, 'sh.exe')))) return null;
  const gitRoots = [
    ...dirs.filter((dir) => /[\\/]git[\\/]cmd[\\/]?$/i.test(dir)).map((dir) => path.dirname(dir)),
    path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git'),
    path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Git'),
  ];
  const root = gitRoots.find((dir) => exists(path.join(dir, 'bin', 'sh.exe')));
  return root ? path.join(root, 'bin') : null;
};
