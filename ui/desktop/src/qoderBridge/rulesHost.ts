import fs from 'node:fs';
import path from 'node:path';
import type { RuleDoc } from '../shared/knowledge';
import { writeUtf8NoBom } from './providerConfig';

export function getGlobalRulesPath(dataDir: string): string {
  return path.join(dataDir, 'rules', 'AGENTS.md');
}

function readUtf8IfFile(filePath: string): string | null {
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      return null;
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  } catch {
    return null;
  }
}

/** Rule files read at the task folder root, in this order (S25: CLAUDE.md, .cursorrules, .cursor/rules). */
export const ROOT_RULE_FILES = ['AGENTS.md', 'CLAUDE.md', '.cursorrules', '.goosehints', path.join('.qoder', 'AGENTS.md')];
/** Rule files picked up in sub-folders (they apply to that folder). */
export const NESTED_RULE_FILES = ['AGENTS.md', 'CLAUDE.md'];
export const RULES_LIMITS = {
  /** How deep below the task folder nested rule files are looked for. */
  nestedDepth: 3,
  /** At most this many nested files. */
  nestedFiles: 8,
  /** One file is cut after this many characters. */
  fileChars: 16_000,
  /** All project rules together (root + nested + .cursor/rules). */
  totalChars: 48_000,
  /** Folders visited while looking for nested files. */
  scannedDirs: 400,
};
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.venv', 'venv', '__pycache__', 'target', '.cache', 'coverage', '.turbo', '.idea', '.vscode']);

function findNestedRuleFiles(root: string): string[] {
  const found: string[] = [];
  let scanned = 0;
  const walk = (dir: string, depth: number): void => {
    if (depth > RULES_LIMITS.nestedDepth || found.length >= RULES_LIMITS.nestedFiles || scanned >= RULES_LIMITS.scannedDirs) return;
    scanned += 1;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (depth > 0) {
      for (const name of NESTED_RULE_FILES) {
        if (found.length >= RULES_LIMITS.nestedFiles) return;
        if (entries.some((e) => e.isFile() && e.name === name)) found.push(path.join(dir, name));
      }
    }
    const subdirs = entries
      .filter((e) => e.isDirectory() && !e.isSymbolicLink() && !SKIP_DIRS.has(e.name) && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    for (const name of subdirs) walk(path.join(dir, name), depth + 1);
  };
  walk(root, 0);
  return found;
}

function cursorRuleFiles(root: string): string[] {
  const dir = path.join(root, '.cursor', 'rules');
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.(mdc|md)$/i.test(e.name))
      .map((e) => path.join(dir, e.name))
      .sort();
  } catch {
    return [];
  }
}

export function loadRules(dataDir: string, cwd?: string): RuleDoc[] {
  const docs: RuleDoc[] = [];
  const globalPath = getGlobalRulesPath(dataDir);
  const globalContent = readUtf8IfFile(globalPath) ?? '';
  docs.push({
    source: 'global',
    path: globalPath,
    content: globalContent,
  });

  if (cwd && cwd.trim()) {
    const resolvedCwd = path.resolve(cwd.trim());
    const candidates = [
      ...ROOT_RULE_FILES.map((f) => path.join(resolvedCwd, f)),
      ...cursorRuleFiles(resolvedCwd),
      ...findNestedRuleFiles(resolvedCwd),
    ];
    const seen = new Set<string>();
    let total = 0;
    for (const candidate of candidates) {
      const normalized = path.normalize(candidate).toLowerCase();
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      const raw = readUtf8IfFile(candidate);
      if (raw === null || raw.trim().length === 0) continue;
      const room = RULES_LIMITS.totalChars - total;
      if (room <= 0) break;
      const cap = Math.min(RULES_LIMITS.fileChars, room);
      const content = raw.length > cap ? `${raw.slice(0, cap)}\n[… truncated: ${raw.length - cap} more characters in ${path.basename(candidate)}]` : raw;
      total += Math.min(raw.length, cap);
      docs.push({
        source: 'project',
        path: candidate,
        content,
        relPath: path.relative(resolvedCwd, candidate).replace(/\\/g, '/'),
      });
    }
  }

  return docs;
}

async function readUtf8IfFileAsync(filePath: string): Promise<string | null> {
  try {
    const st = await fs.promises.stat(filePath);
    if (!st.isFile()) return null;
    const raw = await fs.promises.readFile(filePath, 'utf8');
    return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  } catch {
    return null;
  }
}

async function findNestedRuleFilesAsync(root: string): Promise<string[]> {
  const found: string[] = [];
  let scanned = 0;
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > RULES_LIMITS.nestedDepth || found.length >= RULES_LIMITS.nestedFiles || scanned >= RULES_LIMITS.scannedDirs) return;
    scanned += 1;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (depth > 0) {
      for (const name of NESTED_RULE_FILES) {
        if (found.length >= RULES_LIMITS.nestedFiles) return;
        if (entries.some((e) => e.isFile() && e.name === name)) found.push(path.join(dir, name));
      }
    }
    const subdirs = entries
      .filter((e) => e.isDirectory() && !e.isSymbolicLink() && !SKIP_DIRS.has(e.name) && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    for (const name of subdirs) await walk(path.join(dir, name), depth + 1);
  };
  await walk(root, 0);
  return found;
}

async function cursorRuleFilesAsync(root: string): Promise<string[]> {
  const dir = path.join(root, '.cursor', 'rules');
  try {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && /\.(mdc|md)$/i.test(e.name))
      .map((e) => path.join(dir, e.name))
      .sort();
  } catch {
    return [];
  }
}

/** Async counterpart of loadRules: file I/O runs on libuv threads instead of blocking Electron main. */
export async function loadRulesAsync(dataDir: string, cwd?: string): Promise<RuleDoc[]> {
  const docs: RuleDoc[] = [];
  const globalPath = getGlobalRulesPath(dataDir);
  const globalContent = (await readUtf8IfFileAsync(globalPath)) ?? '';
  docs.push({ source: 'global', path: globalPath, content: globalContent });

  if (cwd && cwd.trim()) {
    const resolvedCwd = path.resolve(cwd.trim());
    const [cursorCandidates, nestedCandidates] = await Promise.all([
      cursorRuleFilesAsync(resolvedCwd),
      findNestedRuleFilesAsync(resolvedCwd),
    ]);
    const rootCandidates = ROOT_RULE_FILES.map((f) => path.join(resolvedCwd, f));
    const candidates = [...rootCandidates, ...cursorCandidates, ...nestedCandidates];
    const seen = new Set<string>();
    const uniqueCandidates: string[] = [];
    for (const candidate of candidates) {
      const normalized = path.normalize(candidate).toLowerCase();
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      uniqueCandidates.push(candidate);
    }
    const rawList = await Promise.all(uniqueCandidates.map((candidate) => readUtf8IfFileAsync(candidate)));
    let total = 0;
    for (let i = 0; i < uniqueCandidates.length; i++) {
      const raw = rawList[i];
      if (raw === null || raw.trim().length === 0) continue;
      const room = RULES_LIMITS.totalChars - total;
      if (room <= 0) break;
      const cap = Math.min(RULES_LIMITS.fileChars, room);
      const candidate = uniqueCandidates[i];
      const content = raw.length > cap ? `${raw.slice(0, cap)}\n[… truncated: ${raw.length - cap} more characters in ${path.basename(candidate)}]` : raw;
      total += Math.min(raw.length, cap);
      docs.push({
        source: 'project',
        path: candidate,
        content,
        relPath: path.relative(resolvedCwd, candidate).replace(/\\/g, '/'),
      });
    }
  }
  return docs;
}

const COMPOSED_RULES_MAX_TTL_MS = 30_000;
const composedRulesCache = new Map<string, { fingerprint: string; atMono: number; value: string }>();

function statStampSync(p: string): string {
  try {
    const st = fs.statSync(p, { throwIfNoEntry: false });
    return st ? `${st.size}:${st.mtimeMs}` : '0:0';
  } catch {
    return '0:0';
  }
}

/** Pure stat fingerprint (no file reads, no fs.promises queue): external edits to root rule files invalidate at once. */
function rulesFingerprintSync(dataDir: string, cwd?: string): string {
  const parts = [statStampSync(getGlobalRulesPath(dataDir))];
  if (cwd && cwd.trim()) {
    const resolved = path.resolve(cwd.trim());
    for (const f of ROOT_RULE_FILES) parts.push(statStampSync(path.join(resolved, f)));
    parts.push(statStampSync(path.join(resolved, '.cursor', 'rules')));
  }
  return parts.join('|');
}

export async function composeRulesSystemPromptAsync(
  dataDir: string,
  cwd?: string,
  extraSystemPrompt?: string,
): Promise<string> {
  const key = `${path.resolve(dataDir)}\u0000${cwd && cwd.trim() ? path.resolve(cwd.trim()) : ''}\u0000${extraSystemPrompt ?? ''}`;
  const nowMono = performance.now();
  const fp = rulesFingerprintSync(dataDir, cwd);
  const hit = composedRulesCache.get(key);
  if (hit && hit.fingerprint === fp && nowMono - hit.atMono < COMPOSED_RULES_MAX_TTL_MS) return hit.value;
  const value = composeFromDocs(await loadRulesAsync(dataDir, cwd), extraSystemPrompt);
  if (composedRulesCache.size > 64) composedRulesCache.clear();
  composedRulesCache.set(key, { fingerprint: fp, atMono: nowMono, value });
  return value;
}

function composeFromDocs(docs: RuleDoc[], extraSystemPrompt?: string): string {
  const sections: string[] = [];
  for (const doc of docs) {
    const trimmed = doc.content.trim();
    if (!trimmed) continue;
    if (doc.source === 'global') {
      sections.push(`# Global Skein Rules\n${trimmed}`);
    } else {
      const rel = doc.relPath ?? path.basename(doc.path);
      const scope = rel.includes('/') && !rel.startsWith('.') ? ` — applies to ${rel.slice(0, rel.lastIndexOf('/'))}/` : '';
      sections.push(`# Project Rules (${rel}${scope})\n${trimmed}`);
    }
  }
  const extra = extraSystemPrompt?.trim();
  if (extra) sections.push(`# Session Instructions\n${extra}`);
  return sections.join('\n\n').trim();
}

export function saveGlobalRules(dataDir: string, content: string): RuleDoc {
  const globalPath = getGlobalRulesPath(dataDir);
  writeUtf8NoBom(globalPath, content);
  composedRulesCache.clear();
  return {
    source: 'global',
    path: globalPath,
    content: content.charCodeAt(0) === 0xfeff ? content.slice(1) : content,
  };
}

export function saveProjectRules(cwd: string, content: string): RuleDoc {
  if (!cwd || !fs.existsSync(cwd)) {
    throw new Error('Workspace path does not exist');
  }
  const realCwd = fs.realpathSync(cwd);
  if (!fs.statSync(realCwd).isDirectory()) {
    throw new Error('Workspace path is not a directory');
  }
  const targetPath = path.join(realCwd, 'AGENTS.md');
  writeUtf8NoBom(targetPath, content);
  composedRulesCache.clear();
  return {
    source: 'project',
    path: targetPath,
    relPath: 'AGENTS.md',
    content: content.charCodeAt(0) === 0xfeff ? content.slice(1) : content,
  };
}

export function composeRulesSystemPrompt(
  dataDir: string,
  cwd?: string,
  extraSystemPrompt?: string,
): string {
  return composeFromDocs(loadRules(dataDir, cwd), extraSystemPrompt);
}
