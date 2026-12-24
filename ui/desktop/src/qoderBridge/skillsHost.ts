import fs from 'node:fs';
import path from 'node:path';
import type { CreateSkillInput, SkillDescriptor, UpdateSkillInput } from '../shared/knowledge';
import { resolveResourcePath, writeUtf8NoBom } from './providerConfig';

const STATE_FILE = 'skills-state.json';
const SEEDED_MARKER = '.starter-seeded';
// Bump when a skill is added to an existing late pack: old profiles must receive missing skills once without re-adding deleted ones later.
const SEEDED_VERSION = 'v2';
/** Packs added after the first release: seeded once into data dirs that were already seeded. */
const LATE_STARTER_PACKS = ['commands', 'office', 'browser', 'wiki'];

export function getSkillsRootDir(dataDir: string): string {
  return path.join(path.resolve(dataDir), 'skills');
}

export function getGooseConfigSkillsDir(gooseRoot: string): string {
  return path.join(path.resolve(gooseRoot), 'config', 'skills');
}

export function toSafeSkillSlug(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || `skill-${Date.now()}`;
}

export interface ParsedSkillMd {
  name: string;
  description: string;
  allowedTools?: string[];
  body: string;
  hasFrontmatter: boolean;
}

export function parseSkillMarkdown(raw: string, fallbackSlug: string): ParsedSkillMd {
  const text = raw.replace(/^\uFEFF/, '');
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!fmMatch) {
    const body = text.trim();
    const firstLine =
      body
        .split(/\r?\n/)
        .map((l) => l.replace(/^#+\s*/, '').trim())
        .find(Boolean) || fallbackSlug;
    return {
      name: fallbackSlug,
      description: firstLine.slice(0, 200),
      body,
      hasFrontmatter: false,
    };
  }

  const fmBlock = fmMatch[1];
  const body = fmMatch[2].trim();
  let name = fallbackSlug;
  let description = '';
  let allowedTools: string[] | undefined;

  const lines = fmBlock.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const val = kv[2].trim().replace(/^["']|["']$/g, '');
    if (key === 'name' && val) {
      name = val;
    } else if (key === 'description') {
      if (val === '|' || val === '>') {
        const blockLines: string[] = [];
        while (i + 1 < lines.length && (/^\s+/.test(lines[i + 1]) || !lines[i + 1].trim())) {
          i += 1;
          blockLines.push(lines[i].trim());
        }
        description = blockLines.filter(Boolean).join(' ');
      } else {
        description = val;
      }
    } else if ((key === 'allowed-tools' || key === 'allowedtools') && val) {
      allowedTools = val
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }

  return {
    name,
    description: description || name,
    ...(allowedTools?.length ? { allowedTools } : {}),
    body,
    hasFrontmatter: true,
  };
}

export function formatSkillMarkdown(input: {
  name: string;
  description: string;
  body: string;
  allowedTools?: string[];
}): string {
  const safeName = input.name.trim() || 'custom-skill';
  const safeDesc = (input.description.trim() || safeName).replace(/\r?\n/g, ' ');
  const fmLines = [
    '---',
    `name: ${JSON.stringify(safeName)}`,
    `description: ${JSON.stringify(safeDesc)}`,
  ];
  if (input.allowedTools && input.allowedTools.length > 0) {
    fmLines.push(`allowed-tools: ${input.allowedTools.join(', ')}`);
  }
  fmLines.push('---', '', input.body.trim(), '');
  return fmLines.join('\n');
}

export function readSkillsState(dataDir: string): Record<string, boolean> {
  const statePath = path.join(getSkillsRootDir(dataDir), STATE_FILE);
  try {
    if (fs.existsSync(statePath)) {
      const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const out: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof v === 'boolean') out[k] = v;
        }
        return out;
      }
    }
  } catch {
    // Fallback to empty state
  }
  return {};
}

export function writeSkillsState(dataDir: string, state: Record<string, boolean>): void {
  const statePath = path.join(getSkillsRootDir(dataDir), STATE_FILE);
  writeUtf8NoBom(statePath, `${JSON.stringify(state, null, 2)}\n`);
}

function copyDirRecursive(srcDir: string, destDir: string): void {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export function ensureStarterSkills(dataDir: string, starterSourceDir?: string): number {
  const root = getSkillsRootDir(dataDir);
  fs.mkdirSync(root, { recursive: true });
  const markerPath = path.join(root, SEEDED_MARKER);
  const initialSeed = !fs.existsSync(markerPath);
  const packMarkerCurrent = (p: string): boolean => {
    const file = path.join(root, `${SEEDED_MARKER}-${p}`);
    return fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes(SEEDED_VERSION);
  };
  const latePacks = LATE_STARTER_PACKS.filter((p) => !packMarkerCurrent(p));
  if (!initialSeed && latePacks.length === 0) {
    return 0;
  }

  const source = starterSourceDir ?? resolveResourcePath('starter-skills');
  if (!fs.existsSync(source) || !fs.statSync(source).isDirectory()) {
    return 0;
  }

  let copied = 0;
  for (const packEntry of fs.readdirSync(source, { withFileTypes: true })) {
    if (!packEntry.isDirectory()) continue;
    if (!initialSeed && !latePacks.includes(packEntry.name)) continue;
    const packDir = path.join(source, packEntry.name);
    for (const skillEntry of fs.readdirSync(packDir, { withFileTypes: true })) {
      if (!skillEntry.isDirectory()) continue;
      const skillMd = path.join(packDir, skillEntry.name, 'SKILL.md');
      if (!fs.existsSync(skillMd)) continue;
      const destSkillDir = path.join(root, packEntry.name, skillEntry.name);
      const destSkillMd = path.join(destSkillDir, 'SKILL.md');
      if (!fs.existsSync(destSkillMd)) {
        copyDirRecursive(path.join(packDir, skillEntry.name), destSkillDir);
        copied += 1;
      }
    }
  }

  const stamp = `${new Date().toISOString()} ${SEEDED_VERSION}\n`;
  if (initialSeed) writeUtf8NoBom(markerPath, stamp);
  for (const p of initialSeed ? LATE_STARTER_PACKS : latePacks) writeUtf8NoBom(path.join(root, `${SEEDED_MARKER}-${p}`), stamp);
  return copied;
}

function readSkillDescriptor(
  skillDir: string,
  slug: string,
  pack: string,
  source: 'global' | 'project',
  stateMap: Record<string, boolean>,
): SkillDescriptor | null {
  const skillMdPath = path.join(skillDir, 'SKILL.md');
  if (!fs.existsSync(skillMdPath)) return null;
  try {
    const raw = fs.readFileSync(skillMdPath, 'utf8');
    const parsed = parseSkillMarkdown(raw, slug);
    const enabled = stateMap[slug] !== false;
    return {
      name: parsed.name,
      slug,
      pack,
      enabled,
      description: parsed.description,
      ...(parsed.allowedTools ? { allowedTools: parsed.allowedTools } : {}),
      dirPath: skillDir,
      skillMdPath,
      body: parsed.body,
      source,
    };
  } catch {
    return null;
  }
}

export function listSkills(dataDir: string, cwd?: string): SkillDescriptor[] {
  const root = getSkillsRootDir(dataDir);
  const stateMap = readSkillsState(dataDir);
  const result: SkillDescriptor[] = [];
  const seen = new Set<string>();

  if (fs.existsSync(root) && fs.statSync(root).isDirectory()) {
    for (const topEntry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!topEntry.isDirectory() || topEntry.name.startsWith('.')) continue;
      const topPath = path.join(root, topEntry.name);
      const directSkillMd = path.join(topPath, 'SKILL.md');

      if (fs.existsSync(directSkillMd)) {
        const slug = topEntry.name;
        const desc = readSkillDescriptor(topPath, slug, 'custom', 'global', stateMap);
        if (desc && !seen.has(`global:${desc.slug}`)) {
          seen.add(`global:${desc.slug}`);
          result.push(desc);
        }
        continue;
      }

      const pack = topEntry.name;
      for (const skillEntry of fs.readdirSync(topPath, { withFileTypes: true })) {
        if (!skillEntry.isDirectory() || skillEntry.name.startsWith('.')) continue;
        const skillPath = path.join(topPath, skillEntry.name);
        const desc = readSkillDescriptor(skillPath, skillEntry.name, pack, 'global', stateMap);
        if (desc && !seen.has(`global:${desc.slug}`)) {
          seen.add(`global:${desc.slug}`);
          result.push(desc);
        }
      }
    }
  }

  if (cwd && cwd.trim()) {
    const projectDirs = [
      path.join(path.resolve(cwd), '.agents', 'skills'),
      path.join(path.resolve(cwd), '.goose', 'skills'),
    ];
    for (const pDir of projectDirs) {
      if (!fs.existsSync(pDir) || !fs.statSync(pDir).isDirectory()) continue;
      for (const entry of fs.readdirSync(pDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        const skillPath = path.join(pDir, entry.name);
        const desc = readSkillDescriptor(skillPath, entry.name, 'project', 'project', stateMap);
        if (desc && !seen.has(`project:${desc.slug}`)) {
          seen.add(`project:${desc.slug}`);
          result.push(desc);
        }
      }
    }
  }

  return result.sort((a, b) =>
    a.pack === b.pack ? a.name.localeCompare(b.name) : a.pack.localeCompare(b.pack),
  );
}

export function getSkill(
  dataDir: string,
  nameOrSlug: string,
  cwd?: string,
): SkillDescriptor | null {
  const needle = nameOrSlug.trim().toLowerCase();
  const all = listSkills(dataDir, cwd);
  return (
    all.find((s) => s.slug.toLowerCase() === needle || s.name.toLowerCase() === needle) ?? null
  );
}

/**
 * Syncs enabled global skills into the isolated GOOSE_PATH_ROOT/config/skills/<slug>/ directory
 * so Goose's native load_skill tool discovers only enabled skills without touching user home dirs.
 */
export interface ExtraSkillSource {
  slug: string;
  dirPath: string;
}

/** Goose addresses a skill by its front-matter name; plugin skills are renamed to their `<id>-<skill>` slug. */
export function withSkillName(md: string, slug: string): string {
  const body = md.replace(/^\uFEFF/, '');
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(body);
  if (!fm) return `---\nname: ${slug}\ndescription: ${slug}\n---\n\n${body}`;
  const lines = fm[1].split(/\r?\n/);
  const idx = lines.findIndex((l) => /^name\s*:/.test(l));
  if (idx >= 0) lines[idx] = `name: ${slug}`;
  else lines.unshift(`name: ${slug}`);
  return `---\n${lines.join('\n')}\n---${body.slice(fm[0].length)}`;
}

let extraSkillSources: () => ExtraSkillSource[] = () => [];

/** Plugins register their skill folders here so every sync keeps them next to the pack skills. */
export function setExtraSkillSources(provider: () => ExtraSkillSource[]): void {
  extraSkillSources = provider;
  skillSyncFingerprints.clear();
}

const skillSyncFingerprints = new Map<string, string>();

function statStamp(p: string): string {
  const st = fs.statSync(p, { throwIfNoEntry: false });
  return st ? `${st.size}:${st.mtimeMs}` : '0:0';
}

/** Stat-only fingerprint (never reads SKILL.md contents) covering skill dirs, state file and extra sources. */
function computeSkillsSyncFingerprint(dataDir: string, targetRoot: string): string {
  const parts: string[] = [];
  const root = getSkillsRootDir(dataDir);
  const walk = (dir: string, rel: string, depth: number): void => {
    if (depth > 3) return;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries.slice().sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        parts.push(`d:${r}:${statStamp(abs)}`);
        walk(abs, r, depth + 1);
      } else if (e.isFile()) {
        parts.push(`f:${r}:${statStamp(abs)}`);
      }
    }
  };
  walk(root, '', 0);
  const stateFile = path.join(dataDir, 'skills', 'skills-state.json');
  parts.push(`state:${statStamp(stateFile)}`);
  for (const extra of extraSkillSources()) {
    parts.push(`extra:${extra.slug}:${path.resolve(extra.dirPath)}:${statStamp(path.join(extra.dirPath, 'SKILL.md'))}`);
  }
  parts.push(`target:${statStamp(targetRoot)}`);
  return parts.join('|');
}

/**
 * Skips the skill scan and SKILL.md reads entirely when nothing under skills changed since the last sync.
 * Returns true when a sync ran, false when skipped.
 */
export function syncSkillsToGooseRootIfChanged(dataDir: string, gooseRoot?: string): boolean {
  if (!gooseRoot || !gooseRoot.trim()) return false;
  const targetRoot = getGooseConfigSkillsDir(gooseRoot.trim());
  const cacheKey = `${path.resolve(dataDir)}\u0000${path.resolve(targetRoot)}`;
  if (!fs.existsSync(targetRoot)) {
    syncSkillsToGooseRoot(dataDir, gooseRoot);
    return true;
  }
  const fp = computeSkillsSyncFingerprint(dataDir, targetRoot);
  if (skillSyncFingerprints.get(cacheKey) === fp) return false;
  syncSkillsToGooseRoot(dataDir, gooseRoot);
  return true;
}

export function syncSkillsToGooseRoot(dataDir: string, gooseRoot?: string): void {
  if (!gooseRoot || !gooseRoot.trim()) return;
  const targetRoot = getGooseConfigSkillsDir(gooseRoot.trim());
  fs.mkdirSync(targetRoot, { recursive: true });

  const globalSkills = listSkills(dataDir).filter((s) => s.source === 'global');
  const enabledSlugs = new Set<string>();

  for (const extra of extraSkillSources()) {
    const srcMd = path.join(extra.dirPath, 'SKILL.md');
    if (!fs.existsSync(srcMd)) continue;
    enabledSlugs.add(extra.slug);
    const destDir = path.join(targetRoot, extra.slug);
    const destMd = path.join(destDir, 'SKILL.md');
    const srcContent = withSkillName(fs.readFileSync(srcMd, 'utf8'), extra.slug);
    const existing = fs.existsSync(destMd) ? fs.readFileSync(destMd, 'utf8') : null;
    if (existing !== srcContent) {
      fs.rmSync(destDir, { recursive: true, force: true });
      copyDirRecursive(extra.dirPath, destDir);
      writeUtf8NoBom(destMd, srcContent);
    }
  }

  for (const skill of globalSkills) {
    if (!skill.enabled) continue;
    enabledSlugs.add(skill.slug);
    const destDir = path.join(targetRoot, skill.slug);
    const destMd = path.join(destDir, 'SKILL.md');
    const srcContent = fs.readFileSync(skill.skillMdPath, 'utf8');
    const existingContent = fs.existsSync(destMd) ? fs.readFileSync(destMd, 'utf8') : null;
    if (existingContent !== srcContent) {
      copyDirRecursive(skill.dirPath, destDir);
    }
  }

  for (const entry of fs.readdirSync(targetRoot, { withFileTypes: true })) {
    if (entry.isDirectory() && !enabledSlugs.has(entry.name)) {
      fs.rmSync(path.join(targetRoot, entry.name), { recursive: true, force: true });
    }
  }
  if (skillSyncFingerprints.size > 32) skillSyncFingerprints.clear();
  skillSyncFingerprints.set(`${path.resolve(dataDir)}\u0000${path.resolve(targetRoot)}`, computeSkillsSyncFingerprint(dataDir, targetRoot));
}

export function setSkillEnabled(
  dataDir: string,
  slug: string,
  enabled: boolean,
  gooseRoot?: string,
  cwd?: string,
): SkillDescriptor[] {
  const state = readSkillsState(dataDir);
  state[slug] = enabled;
  writeSkillsState(dataDir, state);
  syncSkillsToGooseRoot(dataDir, gooseRoot);
  return listSkills(dataDir, cwd);
}

export function createSkill(
  dataDir: string,
  input: CreateSkillInput,
  gooseRoot?: string,
): SkillDescriptor {
  const slug = toSafeSkillSlug(input.name);
  const skillDir = path.join(getSkillsRootDir(dataDir), 'custom', slug);
  const skillMdPath = path.join(skillDir, 'SKILL.md');
  const content = formatSkillMarkdown({
    name: input.name.trim() || slug,
    description: input.description,
    body: input.body,
    allowedTools: input.allowedTools,
  });
  writeUtf8NoBom(skillMdPath, content);

  const state = readSkillsState(dataDir);
  state[slug] = true;
  writeSkillsState(dataDir, state);
  syncSkillsToGooseRoot(dataDir, gooseRoot);

  const created = readSkillDescriptor(skillDir, slug, 'custom', 'global', state);
  if (!created) {
    throw new Error(`Failed to create skill ${slug}`);
  }
  return created;
}

export function updateSkill(
  dataDir: string,
  input: UpdateSkillInput,
  gooseRoot?: string,
): SkillDescriptor {
  const slug = toSafeSkillSlug(input.slug || input.name);
  const existing = getSkill(dataDir, slug, input.cwd);
  const skillDir = existing?.dirPath ?? path.join(getSkillsRootDir(dataDir), 'custom', slug);
  const skillMdPath = existing?.skillMdPath ?? path.join(skillDir, 'SKILL.md');
  const content = formatSkillMarkdown({
    name: input.name.trim() || slug,
    description: input.description,
    body: input.body,
    allowedTools: existing?.allowedTools,
  });
  writeUtf8NoBom(skillMdPath, content);

  const state = readSkillsState(dataDir);
  syncSkillsToGooseRoot(dataDir, gooseRoot);

  const updated = readSkillDescriptor(
    skillDir,
    slug,
    existing?.pack ?? 'custom',
    existing?.source ?? 'global',
    state,
  );
  if (!updated) {
    throw new Error(`Failed to update skill ${slug}`);
  }
  return updated;
}

function collectImportableSkillDirs(
  rootFolder: string,
  depth = 0,
): Array<{ dir: string; pack: string; slug: string }> {
  if (!fs.existsSync(rootFolder) || !fs.statSync(rootFolder).isDirectory()) {
    return [];
  }
  const directMd = path.join(rootFolder, 'SKILL.md');
  if (fs.existsSync(directMd)) {
    return [
      {
        dir: rootFolder,
        pack: 'imported',
        slug: toSafeSkillSlug(path.basename(rootFolder)),
      },
    ];
  }
  if (depth >= 2) return [];

  const found: Array<{ dir: string; pack: string; slug: string }> = [];
  for (const entry of fs.readdirSync(rootFolder, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const subDir = path.join(rootFolder, entry.name);
    const subMd = path.join(subDir, 'SKILL.md');
    if (fs.existsSync(subMd)) {
      found.push({
        dir: subDir,
        pack: depth === 0 ? 'imported' : toSafeSkillSlug(path.basename(rootFolder)),
        slug: toSafeSkillSlug(entry.name),
      });
    } else if (depth === 0) {
      found.push(...collectImportableSkillDirs(subDir, depth + 1));
    }
  }
  return found;
}

export function importSkillsFromFolder(
  dataDir: string,
  folderPath: string,
  gooseRoot?: string,
  cwd?: string,
): { imported: number; skills: SkillDescriptor[] } {
  const resolved = path.resolve(folderPath);
  const candidates = collectImportableSkillDirs(resolved);
  const state = readSkillsState(dataDir);
  const root = getSkillsRootDir(dataDir);
  let imported = 0;

  for (const item of candidates) {
    const destDir = path.join(root, item.pack, item.slug);
    copyDirRecursive(item.dir, destDir);
    const destMd = path.join(destDir, 'SKILL.md');
    const raw = fs.readFileSync(destMd, 'utf8');
    const parsed = parseSkillMarkdown(raw, item.slug);
    if (!parsed.hasFrontmatter) {
      writeUtf8NoBom(
        destMd,
        formatSkillMarkdown({
          name: parsed.name,
          description: parsed.description,
          body: parsed.body,
        }),
      );
    }
    state[item.slug] = true;
    imported += 1;
  }

  writeSkillsState(dataDir, state);
  syncSkillsToGooseRoot(dataDir, gooseRoot);
  return { imported, skills: listSkills(dataDir, cwd) };
}
