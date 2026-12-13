import fs from 'node:fs';
import path from 'node:path';
import type { MemoryEntry, MemoryScope, SaveMemoryInput } from '../shared/knowledge';
import { writeUtf8NoBom } from './providerConfig';

interface RawMemoryBlock {
  tagsLine: string;
  content: string;
}

function toSafeFileName(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'general';
}

export function resolveMemoryDir(
  scope: MemoryScope,
  opts: { gooseRoot?: string; dataDir: string; cwd?: string },
): string | null {
  if (scope === 'global') {
    if (opts.gooseRoot && opts.gooseRoot.trim()) {
      return path.join(path.resolve(opts.gooseRoot.trim()), 'config', 'memory');
    }
    return path.join(path.resolve(opts.dataDir), 'memory');
  }
  if (!opts.cwd || !opts.cwd.trim()) {
    return null;
  }
  return path.join(path.resolve(opts.cwd.trim()), '.goose', 'memory');
}

function parseMemoryBlocks(rawText: string): RawMemoryBlock[] {
  const clean = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  if (!clean) return [];

  const chunks = clean.split(/\n{2,}/);
  const blocks: RawMemoryBlock[] = [];
  for (const chunk of chunks) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    const lines = trimmed.split('\n');
    if (lines[0].startsWith('#')) {
      const tagsLine = lines[0].slice(1).trim();
      const content = lines.slice(1).join('\n').trim();
      if (content || tagsLine) {
        blocks.push({ tagsLine, content: content || tagsLine });
      }
    } else {
      blocks.push({ tagsLine: '', content: trimmed });
    }
  }
  return blocks;
}

function serializeMemoryBlocks(blocks: RawMemoryBlock[]): string {
  if (blocks.length === 0) return '';
  return (
    blocks
      .map((b) => (b.tagsLine ? `# ${b.tagsLine}\n${b.content}` : b.content))
      .join('\n\n') + '\n\n'
  );
}

function extractMetaFromBlock(
  fileCategory: string,
  index: number,
  block: RawMemoryBlock,
  scope: MemoryScope,
  filePath: string,
  updatedAt: string,
): MemoryEntry {
  // Support optional structured marker `# title:<...> | summary:<...> | source:<...> | tags...`
  let title = '';
  let summary = '';
  let source = '';
  const tagsParts = block.tagsLine.split('|').map((s) => s.trim());
  for (const part of tagsParts) {
    if (part.toLowerCase().startsWith('title:')) {
      title = part.slice('title:'.length).trim();
    } else if (part.toLowerCase().startsWith('summary:')) {
      summary = part.slice('summary:'.length).trim();
    } else if (part.toLowerCase().startsWith('source:')) {
      source = part.slice('source:'.length).trim();
    }
  }

  const firstContentLine =
    block.content
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) || fileCategory;
  if (!title) {
    title = block.tagsLine && !block.tagsLine.includes(':')
      ? `${fileCategory}: ${block.tagsLine}`
      : firstContentLine.slice(0, 64);
  }
  if (!summary) {
    summary = firstContentLine.slice(0, 110);
  }

  return {
    slug: `${fileCategory}#${index}`,
    scope,
    title,
    category: fileCategory,
    summary,
    content: block.content,
    source: source || 'agent',
    filePath,
    updatedAt,
  };
}

function readScopeMemories(
  scope: MemoryScope,
  dirPath: string | null,
): MemoryEntry[] {
  if (!dirPath || !fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    return [];
  }
  const entries: MemoryEntry[] = [];
  for (const file of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (!file.isFile() || !file.name.endsWith('.txt')) continue;
    const fullPath = path.join(dirPath, file.name);
    const category = file.name.slice(0, -4);
    const stat = fs.statSync(fullPath);
    const updatedAt = stat.mtime.toISOString();
    const raw = fs.readFileSync(fullPath, 'utf8');
    const blocks = parseMemoryBlocks(raw);
    for (let i = 0; i < blocks.length; i += 1) {
      entries.push(extractMetaFromBlock(category, i, blocks[i], scope, fullPath, updatedAt));
    }
  }
  return entries;
}

export function listMemories(
  opts: { gooseRoot?: string; dataDir: string; cwd?: string },
  scope?: MemoryScope,
): MemoryEntry[] {
  const scopes: MemoryScope[] = scope ? [scope] : ['global', 'project'];
  const all: MemoryEntry[] = [];
  for (const sc of scopes) {
    const dir = resolveMemoryDir(sc, opts);
    all.push(...readScopeMemories(sc, dir));
  }
  return all.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

export function getMemory(
  opts: { gooseRoot?: string; dataDir: string; cwd?: string },
  slug: string,
  scope: MemoryScope,
): MemoryEntry | null {
  const items = listMemories(opts, scope);
  return items.find((m) => m.slug === slug) ?? null;
}

export function saveMemory(
  opts: { gooseRoot?: string; dataDir: string; cwd?: string },
  input: SaveMemoryInput,
): MemoryEntry {
  const dir = resolveMemoryDir(input.scope, { ...opts, cwd: input.cwd ?? opts.cwd });
  if (!dir) {
    throw new Error('Cannot save project memory without an active workspace directory');
  }
  fs.mkdirSync(dir, { recursive: true });

  const category = toSafeFileName(input.category || 'general');
  const targetPath = path.join(dir, `${category}.txt`);
  const cleanTitle = input.title.trim().replace(/[|\r\n]+/g, ' ');
  const cleanSummary = input.summary.trim().replace(/[|\r\n]+/g, ' ');
  const cleanSource = (input.source?.trim() || 'manual').replace(/[|\r\n]+/g, ' ');
  const newBlock: RawMemoryBlock = {
    tagsLine: `title:${cleanTitle} | summary:${cleanSummary} | source:${cleanSource}`,
    content: input.content.trim(),
  };

  let existingBlocks = fs.existsSync(targetPath)
    ? parseMemoryBlocks(fs.readFileSync(targetPath, 'utf8'))
    : [];

  let resultIndex = existingBlocks.length;
  if (input.slug) {
    const hashIdx = input.slug.lastIndexOf('#');
    if (hashIdx > 0) {
      const oldCategory = input.slug.slice(0, hashIdx);
      const oldIdx = Number(input.slug.slice(hashIdx + 1));
      if (oldCategory === category && Number.isInteger(oldIdx) && oldIdx >= 0 && oldIdx < existingBlocks.length) {
        existingBlocks[oldIdx] = newBlock;
        resultIndex = oldIdx;
      } else {
        // Category changed: remove from old file if present, append to new category file
        deleteMemory(
          { ...opts, cwd: input.cwd ?? opts.cwd },
          input.slug,
          input.scope,
        );
        existingBlocks = fs.existsSync(targetPath)
          ? parseMemoryBlocks(fs.readFileSync(targetPath, 'utf8'))
          : [];
        resultIndex = existingBlocks.length;
        existingBlocks.push(newBlock);
      }
    } else {
      existingBlocks.push(newBlock);
    }
  } else {
    existingBlocks.push(newBlock);
  }

  writeUtf8NoBom(targetPath, serializeMemoryBlocks(existingBlocks));
  const updatedAt = new Date().toISOString();
  return extractMetaFromBlock(category, resultIndex, newBlock, input.scope, targetPath, updatedAt);
}

export function deleteMemory(
  opts: { gooseRoot?: string; dataDir: string; cwd?: string },
  slug: string,
  scope: MemoryScope,
): boolean {
  const dir = resolveMemoryDir(scope, opts);
  if (!dir || !fs.existsSync(dir)) return false;

  const hashIdx = slug.lastIndexOf('#');
  const category = hashIdx > 0 ? slug.slice(0, hashIdx) : toSafeFileName(slug);
  const blockIdx = hashIdx > 0 ? Number(slug.slice(hashIdx + 1)) : 0;
  const targetPath = path.join(dir, `${category}.txt`);
  if (!fs.existsSync(targetPath)) return false;

  const blocks = parseMemoryBlocks(fs.readFileSync(targetPath, 'utf8'));
  if (!Number.isInteger(blockIdx) || blockIdx < 0 || blockIdx >= blocks.length) {
    return false;
  }

  blocks.splice(blockIdx, 1);
  if (blocks.length === 0) {
    fs.rmSync(targetPath, { force: true });
  } else {
    writeUtf8NoBom(targetPath, serializeMemoryBlocks(blocks));
  }
  return true;
}

export function searchMemories(
  opts: { gooseRoot?: string; dataDir: string; cwd?: string },
  query: string,
): MemoryEntry[] {
  const q = query.trim().toLowerCase();
  const all = listMemories(opts);
  if (!q) return all;
  return all.filter((m) =>
    `${m.title} ${m.category} ${m.summary} ${m.content} ${m.source ?? ''}`.toLowerCase().includes(q),
  );
}
