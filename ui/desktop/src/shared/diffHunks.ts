export interface DiffHunk {
  id: string;
  startBefore: number;
  startAfter: number;
  removed: string[];
  added: string[];
}

export function computeDiffHunks(before: string, after: string): DiffHunk[] {
  if (before === after) return [];
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix += 1;
  }

  let aEnd = a.length - 1;
  let bEnd = b.length - 1;
  while (aEnd >= prefix && bEnd >= prefix && a[aEnd] === b[bEnd]) {
    aEnd -= 1;
    bEnd -= 1;
  }

  const midA = a.slice(prefix, aEnd + 1);
  const midB = b.slice(prefix, bEnd + 1);
  if (midA.length === 0 && midB.length === 0) return [];

  // Split into contiguous hunks if there are shared unchanged anchor lines inside the middle span
  const hunks: DiffHunk[] = [];
  let i = 0;
  let j = 0;
  let hunkIdx = 0;
  while (i < midA.length || j < midB.length) {
    if (i < midA.length && j < midB.length && midA[i] === midB[j]) {
      i += 1;
      j += 1;
      continue;
    }
    const startBefore = prefix + i + 1;
    const startAfter = prefix + j + 1;
    const removed: string[] = [];
    const added: string[] = [];
    while (i < midA.length || j < midB.length) {
      if (i < midA.length && j < midB.length && midA[i] === midB[j]) break;
      if (i < midA.length && (j >= midB.length || !midB.slice(j, j + 4).includes(midA[i]))) {
        removed.push(midA[i]);
        i += 1;
      } else if (j < midB.length) {
        added.push(midB[j]);
        j += 1;
      }
    }
    if (removed.length > 0 || added.length > 0) {
      hunks.push({
        id: `hunk-${++hunkIdx}`,
        startBefore,
        startAfter,
        removed,
        added,
      });
    }
  }
  return hunks;
}
