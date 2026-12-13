/** S25-J: `path/to/file.ts:12` (also `:12:5`) as the agent writes it in the transcript. */
export interface FileRef {
  path: string;
  line?: number;
}

export function parseFileRef(ref: string): FileRef | null {
  const m = /^(.+?\.[A-Za-z0-9]+)(?::(\d+))?(?::\d+)?$/.exec(ref.trim());
  if (!m) return null;
  const line = m[2] ? Number(m[2]) : undefined;
  return { path: m[1], ...(line && line > 0 ? { line } : {}) };
}

/** Joins a relative ref onto the task folder (Windows or POSIX); an absolute ref stays as it is. */
export function resolveFileRef(cwd: string, refPath: string): string {
  if (/^[A-Za-z]:[\\/]/.test(refPath) || refPath.startsWith('/') || refPath.startsWith('\\\\')) return refPath;
  const windows = /^[A-Za-z]:[\\/]/.test(cwd) || cwd.includes('\\');
  const sep = windows ? '\\' : '/';
  const rel = refPath.replace(/^\.[\\/]/, '').replace(/[\\/]/g, sep);
  return `${cwd.replace(/[\\/]+$/, '')}${sep}${rel}`;
}
