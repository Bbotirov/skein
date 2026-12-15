// S22c-M2 Repo Wiki core: repo scanning with secret/binary/big-file exclusion, deterministic local
// Wiki + Knowledge Cards generation, card parsing, local search and line diff. Shared by the main-process
// RepoWikiHost and the read-only stdio MCP server wiki-mcp.mjs (tool: wiki_search).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const WIKI_MAX_FILES = 400;
export const WIKI_MAX_FILE_BYTES = 256 * 1024;
export const WIKI_MAX_TOTAL_BYTES = 4 * 1024 * 1024;
export const WIKI_MAX_CARDS = 6;

const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt', '.output', '.cache', '.turbo',
  '.venv', 'venv', 'env', '__pycache__', '.idea', '.vscode', 'target', 'bin', 'obj', '.tmp-e2e-s22', '.tmp-e2e-s22b',
  '.tmp-e2e-s22c', '.tmp-e2e-s22d', '.tmp-e2e-s23', '.tmp-e2e-s24', '.tmp-e2e-s21', '.tmp-e2e-s16', '.tmp-e2e-s17',
  '.skein-ui', 'tmp', 'temp',
]);

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.svgz', '.pdf', '.zip', '.gz', '.tar', '.7z', '.rar',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.dat', '.db', '.sqlite', '.sqlite3', '.mp3', '.mp4', '.mov', '.avi', '.wav',
  '.ogg', '.webm', '.woff', '.woff2', '.ttf', '.otf', '.eot', '.class', '.jar', '.wasm', '.node', '.pt', '.onnx', '.pyc',
]);

const TEXT_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.md', '.mdx', '.txt', '.css', '.scss', '.less', '.html', '.htm',
  '.xml', '.yml', '.yaml', '.toml', '.ini', '.cfg', '.conf', '.sh', '.bash', '.ps1', '.psm1', '.bat', '.cmd', '.py', '.rb',
  '.go', '.rs', '.java', '.kt', '.kts', '.c', '.h', '.cc', '.cpp', '.hpp', '.cs', '.php', '.swift', '.sql', '.graphql',
  '.gql', '.vue', '.svelte', '.env.example', '.gitignore', '.editorconfig', '.dockerignore', '.lock', '.lua', '.r', '.dart',
]);

const SECRET_FILE_PATTERNS = [
  /(^|\/)\.env(\.|$)/i,
  /(^|\/)\.env$/i,
  /(^|\/)[^/]*\.(pem|key|p12|pfx|jks|keystore|crt|cer)$/i,
  /(^|\/)(id_rsa|id_ed25519|id_ecdsa|id_dsa)(\.pub)?$/i,
  /(^|\/)(credentials|secrets?|service[-_]?account|token|tokens)(\.[a-z0-9]+)?$/i,
  /(^|\/)\.(npmrc|netrc|pypirc|htpasswd)$/i,
  /(^|\/)(auth|auth[-_]?config)\.(json|ya?ml|txt)$/i,
];

const SECRET_CONTENT_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\b(?:api[_-]?key|secret|password|passwd|access[_-]?token|auth[_-]?token)\s*[:=]\s*["']?[A-Za-z0-9_\-./+]{12,}/i,
];

function fnv1aHex(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function slugifyRepoPath(repoPath, name) {
  const base = String(name || path.basename(String(repoPath || 'repo')) || 'repo')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'repo';
  const norm = path.resolve(String(repoPath || '')).replace(/\\/g, '/').toLowerCase();
  return `${base}-${fnv1aHex(norm).slice(0, 6)}`;
}

export function parseGitignore(text) {
  const rules = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    let line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    let negated = false;
    if (line.startsWith('!')) {
      negated = true;
      line = line.slice(1);
    }
    const dirOnly = line.endsWith('/');
    if (dirOnly) line = line.slice(0, -1);
    if (!line) continue;
    line = line.replace(/^\/+/, '');
    const escaped = line
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*/g, '§§')
      .replace(/\*/g, '[^/]*')
      .replace(/§§/g, '.*')
      .replace(/\?/g, '[^/]');
    const source = anchoredOrAny(escaped);
    try {
      rules.push({ negated, dirOnly, re: new RegExp(source, 'i') });
    } catch {
      // ignore malformed pattern
    }
  }
  return rules;
}

function anchoredOrAny(pattern) {
  if (pattern.startsWith('.*')) return `(^|/)${pattern.slice(2)}(/|$)`;
  if (!pattern.includes('/')) return `(^|/)${pattern}(/|$)`;
  return `^${pattern}(/|$)`;
}

export function isGitignored(relPath, isDir, rules) {
  const norm = relPath.replace(/\\/g, '/');
  let ignored = false;
  for (const rule of rules) {
    if (rule.dirOnly && !isDir && !norm.includes('/')) {
      // directory-only rules still match files inside that directory through the (/|$) suffix
    }
    if (rule.re.test(norm)) ignored = !rule.negated;
  }
  return ignored;
}

export function isSecretFile(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  return SECRET_FILE_PATTERNS.some((re) => re.test(norm));
}

export function containsSecretContent(text) {
  const s = String(text || '');
  return SECRET_CONTENT_PATTERNS.some((re) => re.test(s));
}

function extOf(name) {
  const lower = name.toLowerCase();
  if (lower === 'dockerfile') return '.dockerfile';
  if (lower.endsWith('.env.example')) return '.env.example';
  const idx = lower.lastIndexOf('.');
  return idx > 0 ? lower.slice(idx) : '';
}

function looksBinary(buf) {
  const n = Math.min(buf.length, 4096);
  for (let i = 0; i < n; i += 1) if (buf[i] === 0) return true;
  return false;
}

/**
 * Walks a repository read-only and returns text files that are safe to index: skips .gitignore matches,
 * hidden VCS/build dirs, dotenv / key / credential files, obvious secret content, binaries and oversized files.
 */
export function collectRepoFiles(repoRoot, opts = {}) {
  const root = path.resolve(String(repoRoot || ''));
  const maxFiles = opts.maxFiles ?? WIKI_MAX_FILES;
  const maxFileBytes = opts.maxFileBytes ?? WIKI_MAX_FILE_BYTES;
  const maxTotalBytes = opts.maxTotalBytes ?? WIKI_MAX_TOTAL_BYTES;
  const skipped = { ignored: 0, secret: 0, binary: 0, large: 0, notText: 0, unreadable: 0 };
  const files = [];
  let totalBytes = 0;
  if (!root || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    return { root, files, skipped, totalBytes, gitignoreRules: 0 };
  }
  let gitignoreText = '';
  try {
    gitignoreText = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  } catch {
    gitignoreText = '';
  }
  const rules = parseGitignore(gitignoreText);
  const walk = (dirAbs, relDir) => {
    if (files.length >= maxFiles) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dirAbs, { withFileTypes: true });
    } catch {
      skipped.unreadable += 1;
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (files.length >= maxFiles) return;
      const rel = relDir ? `${relDir}/${ent.name}` : ent.name;
      const abs = path.join(dirAbs, ent.name);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        if (SKIP_DIRS.has(ent.name.toLowerCase())) continue;
        if (ent.name.startsWith('.') && ent.name !== '.agents' && ent.name !== '.goose' && ent.name !== '.qoder') continue;
        if (isGitignored(rel, true, rules)) {
          skipped.ignored += 1;
          continue;
        }
        walk(abs, rel);
        continue;
      }
      if (!ent.isFile()) continue;
      if (isGitignored(rel, false, rules)) {
        skipped.ignored += 1;
        continue;
      }
      if (isSecretFile(rel)) {
        skipped.secret += 1;
        continue;
      }
      const ext = extOf(ent.name);
      if (BINARY_EXTS.has(ext)) {
        skipped.binary += 1;
        continue;
      }
      let st;
      try {
        st = fs.statSync(abs);
      } catch {
        skipped.unreadable += 1;
        continue;
      }
      if (st.size > maxFileBytes || totalBytes + st.size > maxTotalBytes) {
        skipped.large += 1;
        continue;
      }
      if (ext && !TEXT_EXTS.has(ext) && !ent.name.toLowerCase().startsWith('readme') && !ent.name.toLowerCase().startsWith('license')) {
        skipped.notText += 1;
        continue;
      }
      let buf;
      try {
        buf = fs.readFileSync(abs);
      } catch {
        skipped.unreadable += 1;
        continue;
      }
      if (looksBinary(buf)) {
        skipped.binary += 1;
        continue;
      }
      const text = buf.toString('utf8');
      if (!ext && !text.trim()) {
        skipped.notText += 1;
        continue;
      }
      if (containsSecretContent(text)) {
        skipped.secret += 1;
        continue;
      }
      totalBytes += buf.length;
      files.push({
        rel,
        abs,
        size: buf.length,
        ext: ext || '',
        lines: text.split(/\r?\n/).length,
        text: text.slice(0, maxFileBytes),
      });
    }
  };
  walk(root, '');
  return { root, files, skipped, totalBytes, gitignoreRules: rules.length };
}

/** Picks en/ru: prose files (Markdown/text) are weighted first; a meaningful Cyrillic share means Russian docs. */
export function detectDocLanguage(files) {
  const prose = files.filter((f) => /\.(md|mdx|txt)$/i.test(f.rel) || /(^|\/)readme/i.test(f.rel));
  const sample = [...prose, ...files.filter((f) => !prose.includes(f))].slice(0, 24);
  let cyr = 0;
  let lat = 0;
  for (const f of sample) {
    const text = String(f.text || '').slice(0, 4000);
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      if (code >= 0x0400 && code <= 0x04ff) cyr += 1;
      else if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) lat += 1;
    }
  }
  const total = cyr + lat;
  return total > 40 && cyr / total >= 0.15 ? 'ru' : 'en';
}

const EXT_LANG = {
  '.ts': 'TypeScript', '.tsx': 'TypeScript', '.js': 'JavaScript', '.jsx': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript',
  '.py': 'Python', '.rs': 'Rust', '.go': 'Go', '.java': 'Java', '.kt': 'Kotlin', '.cs': 'C#', '.cpp': 'C++', '.cc': 'C++',
  '.c': 'C', '.h': 'C/C++ header', '.rb': 'Ruby', '.php': 'PHP', '.swift': 'Swift', '.vue': 'Vue', '.svelte': 'Svelte',
  '.html': 'HTML', '.css': 'CSS', '.scss': 'SCSS', '.md': 'Markdown', '.json': 'JSON', '.yml': 'YAML', '.yaml': 'YAML',
  '.toml': 'TOML', '.sh': 'Shell', '.ps1': 'PowerShell', '.sql': 'SQL', '.dart': 'Dart', '.lua': 'Lua',
};

export function analyzeRepo(scan) {
  const files = scan.files;
  const langCounts = new Map();
  const topDirs = new Map();
  const extCounts = new Map();
  for (const f of files) {
    const ext = f.ext.toLowerCase();
    const lang = EXT_LANG[ext];
    if (lang) langCounts.set(lang, (langCounts.get(lang) || 0) + 1);
    extCounts.set(ext || '(none)', (extCounts.get(ext || '(none)') || 0) + 1);
    const first = f.rel.split('/')[0];
    if (f.rel.includes('/')) {
      const cur = topDirs.get(first) || { name: first, files: [], lines: 0 };
      cur.files.push(f.rel);
      cur.lines += f.lines;
      topDirs.set(first, cur);
    }
  }
  const languages = [...langCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const directories = [...topDirs.values()]
    .map((d) => ({ name: d.name, files: d.files.slice(0, 40), fileCount: d.files.length, lines: d.lines }))
    .sort((a, b) => b.fileCount - a.fileCount || a.name.localeCompare(b.name));
  const entryFiles = files
    .filter((f) => !f.rel.includes('/') || /(^|\/)(index|main|app|server|cli)\.(ts|tsx|js|jsx|mjs|py|rs|go)$/i.test(f.rel) || /(^|\/)README/i.test(f.rel))
    .map((f) => f.rel)
    .slice(0, 12);
  const totalLines = files.reduce((sum, f) => sum + f.lines, 0);
  return {
    fileCount: files.length,
    totalBytes: scan.totalBytes,
    totalLines,
    languages,
    directories,
    entryFiles,
    skipped: scan.skipped,
  };
}

export function extractSymbols(text, ext) {
  const out = [];
  const s = String(text || '');
  const push = (name) => {
    if (name && !out.includes(name)) out.push(name);
  };
  if (['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'].includes(ext)) {
    for (const m of s.matchAll(/\bexport\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g)) push(m[1]);
    for (const m of s.matchAll(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/gm)) push(m[1]);
  } else if (ext === '.py') {
    for (const m of s.matchAll(/^\s*(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)/gm)) push(m[1]);
  } else if (['.rs', '.go', '.java', '.kt', '.cs'].includes(ext)) {
    for (const m of s.matchAll(/\b(?:pub\s+)?(?:fn|func|class|interface|struct|enum)\s+([A-Za-z_]\w*)/g)) push(m[1]);
  }
  return out.slice(0, 12);
}

function mdHeadingTitle(slug, fallback) {
  return String(slug || fallback || 'section')
    .split(/[-_]/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function listFiles(files, limit = 20) {
  return files.slice(0, limit).map((f) => f.rel);
}

/** Deterministic local Wiki + Knowledge Cards draft from the scanned repository (used offline and as fallback). */
export function generateWikiDraft(input) {
  const language = input.language === 'ru' ? 'ru' : 'en';
  const ru = language === 'ru';
  const name = String(input.repoName || 'Repository');
  const files = input.files || [];
  const analysis = input.analysis || analyzeRepo({ files, totalBytes: 0, skipped: {} });
  const commit = input.commit || undefined;
  const branch = input.branch || undefined;
  const changedFiles = Array.isArray(input.changedFiles) ? input.changedFiles : [];
  const modelSummary = typeof input.modelSummary === 'string' && input.modelSummary.trim() ? input.modelSummary.trim().slice(0, 1600) : '';
  const langs = analysis.languages.slice(0, 8).map((l) => l.name).join(', ') || (ru ? 'текстовые файлы' : 'text files');
  const dirs = analysis.directories.slice(0, 6);
  const stackLine = langs;
  const listLine = dirs.length ? dirs.map((d) => `\`${d.name}/\``).join(', ') : (ru ? 'корневые файлы' : 'root files');
  const summaryText = modelSummary || (ru
    ? `${name} — локальный репозиторий (${analysis.fileCount} файлов, ${analysis.totalLines} строк). Основной стек: ${stackLine}. Ключевые каталоги: ${listLine}.`
    : `${name} is a local repository with ${analysis.fileCount} files and ${analysis.totalLines} lines. Main stack: ${stackLine}. Key folders: ${listLine}.`);

  const pages = [];
  const overviewContent = [
    `# ${ru ? 'Обзор Repo Wiki' : 'Repo Wiki Overview'} — ${name}`,
    '',
    `## ${ru ? 'Что это' : 'Overview'}`,
    summaryText,
    '',
    `## ${ru ? 'Технологический стек' : 'Technology Stack'}`,
    ...(analysis.languages.length ? analysis.languages.slice(0, 8).map((l) => `- **${l.name}** — ${l.count} ${ru ? 'файл(ов)' : 'file(s)'}`) : [`- ${stackLine}`]),
    ...(input.packageInfo ? [`- Package: **${input.packageInfo.name ?? name}**${input.packageInfo.version ? ` ${input.packageInfo.version}` : ''}`] : []),
    '',
    `## ${ru ? 'Статистика' : 'Repository Stats'}`,
    `- ${ru ? 'Файлов проиндексировано' : 'Indexed files'}: **${analysis.fileCount}**`,
    `- ${ru ? 'Строк кода и документации' : 'Lines'}: **${analysis.totalLines}**`,
    `- ${ru ? 'Каталогов верхнего уровня' : 'Top-level folders'}: **${dirs.length}**`,
    `- Branch: \`${branch || 'n/a'}\`${commit ? ` · commit: \`${commit.slice(0, 10)}\`` : ''}`,
    ...(changedFiles.length ? ['', `## ${ru ? 'Изменения с прошлой версии' : 'Changes Since Previous Version'}`, ...changedFiles.slice(0, 20).map((f) => `- \`${f}\``)] : []),
    '',
    `## ${ru ? 'Навигация' : 'Navigation'}`,
    `- [${ru ? 'Архитектура и модули' : 'Architecture & Modules'}](#architecture)`,
    `- [${ru ? 'Начало работы' : 'Getting Started'}](#setup)`,
  ].join('\n');
  pages.push({ id: 'overview', slug: 'overview', title: ru ? `Обзор Repo Wiki — ${name}` : `Repo Wiki Overview — ${name}`, parent: null, order: 0, summary: summaryText.slice(0, 220), content: overviewContent });

  const archLines = [
    `# ${ru ? 'Архитектура и модули' : 'Architecture & Modules'}`,
    '',
    `## ${ru ? 'Структура каталогов' : 'Directory Structure'}`,
    ...(dirs.length
      ? dirs.map((d) => `- **${d.name}/** — ${d.fileCount} ${ru ? 'файл(ов)' : 'file(s)'}, ${d.lines} ${ru ? 'строк' : 'lines'}: ${d.files.slice(0, 5).map((f) => `\`${f.split('/').slice(1).join('/')}\``).join(', ')}`)
      : [`- ${ru ? 'Проект состоит из файлов в корне репозитория.' : 'The project consists of root-level files.'}`]),
    '',
    `## ${ru ? 'Точки входа' : 'Entry Points'}`,
    ...(analysis.entryFiles.length ? analysis.entryFiles.map((f) => `- \`${f}\``) : [`- ${ru ? 'Явные точки входа не найдены.' : 'No explicit entry points found.'}`]),
    '',
    `## ${ru ? 'Связи' : 'Relationships'}`,
    ...(dirs.length ? dirs.slice(0, 4).map((d) => `- \`${d.name}/\` ${ru ? 'описывается карточкой знаний' : 'is described by a knowledge card'} \`card-${slug(d.name)}\`.`) : [`- ${ru ? 'Карточки знаний формируются по файлам.' : 'Knowledge cards are generated from the files.'}`]),
  ];
  pages.push({ id: 'architecture', slug: 'architecture', title: ru ? 'Архитектура и модули' : 'Architecture & Modules', parent: 'overview', order: 1, summary: ru ? 'Структура каталогов, точки входа и связи между модулями.' : 'Directory structure, entry points and module relationships.', content: archLines.join('\n') });

  const readme = files.find((f) => /^readme\.md$/i.test(f.rel) || /^readme/i.test(f.rel));
  const pkg = input.packageInfo;
  const scriptLines = pkg && pkg.scripts ? Object.entries(pkg.scripts).slice(0, 8).map(([k, v]) => `- \`npm run ${k}\`: \`${String(v).slice(0, 120)}\``) : [];
  const setupLines = [
    `# ${ru ? 'Начало работы и установка' : 'Getting Started & Installation'}`,
    '',
    `## ${ru ? 'Предварительные требования' : 'Prerequisites'}`,
    `- ${ru ? 'Стек репозитория' : 'Repository stack'}: ${stackLine}`,
    '',
    `## ${ru ? 'Запуск' : 'Commands'}`,
    ...(scriptLines.length ? scriptLines : [`- ${ru ? 'Готовые скрипты не найдены; следуйте инструкциям README.' : 'No package scripts found; follow the README instructions.'}`]),
    ...(readme ? ['', `## README`, '', '```md', String(readme.text || '').split(/\r?\n/).slice(0, 24).join('\n'), '```'] : ['']),
  ];
  pages.push({ id: 'setup', slug: 'setup', title: ru ? 'Начало работы и установка' : 'Getting Started & Installation', parent: 'overview', order: 2, summary: ru ? 'Требования, команды запуска и выдержка из README.' : 'Prerequisites, run commands and a README excerpt.', content: setupLines.join('\n') });

  for (const [idx, d] of dirs.slice(0, 2).entries()) {
    const dirFiles = files.filter((f) => f.rel.startsWith(`${d.name}/`));
    const symbols = [];
    for (const f of dirFiles.slice(0, 12)) {
      for (const sym of extractSymbols(f.text, f.ext)) symbols.push(`${sym} (\`${f.rel}\`)`);
    }
    const content = [
      `# ${ru ? 'Модуль' : 'Module'}: ${d.name}`,
      '',
      `## ${ru ? 'Назначение' : 'Responsibilities'}`,
      ru
        ? `Каталог \`${d.name}/\` содержит ${d.fileCount} файл(ов) (~${d.lines} строк).`
        : `The \`${d.name}/\` folder contains ${d.fileCount} file(s) (~${d.lines} lines).`,
      '',
      `## ${ru ? 'Файлы' : 'Files'}`,
      ...dirFiles.slice(0, 15).map((f) => `- \`${f.rel}\` — ${f.lines} ${ru ? 'строк' : 'lines'}`),
      '',
      `## ${ru ? 'Символы' : 'Symbols'}`,
      ...(symbols.length ? [...new Set(symbols)].slice(0, 16).map((s) => `- ${s}`) : [`- ${ru ? 'Публичные символы не найдены.' : 'No public symbols found.'}`]),
    ].join('\n');
    pages.push({
      id: `module-${slug(d.name)}`,
      slug: `module-${slug(d.name)}`,
      title: `${ru ? 'Модуль' : 'Module'}: ${d.name}`,
      parent: 'architecture',
      order: 3 + idx,
      summary: ru ? `Файлы и символы каталога ${d.name}.` : `Files and symbols of the ${d.name} folder.`,
      content,
    });
  }

  const cards = [];
  const pushCard = (card) => {
    if (cards.length >= WIKI_MAX_CARDS) return;
    cards.push({ ...card, tags: [...new Set(card.tags.map((t) => t.toLowerCase()))].slice(0, 6), commit });
  };
  for (const d of dirs.slice(0, 4)) {
    const dirFiles = files.filter((f) => f.rel.startsWith(`${d.name}/`));
    const symbols = [];
    for (const f of dirFiles.slice(0, 10)) for (const s of extractSymbols(f.text, f.ext)) if (!symbols.includes(s)) symbols.push(s);
    const title = `${ru ? 'Модуль' : 'Module'}: ${d.name}`;
    const summary = ru
      ? `Каталог ${d.name} объединяет ${d.fileCount} файл(ов) и ${d.lines} строк. ${symbols.length ? `Ключевые символы: ${symbols.slice(0, 4).join(', ')}.` : 'Публичные символы не выделены.'}`
      : `${d.name} groups ${d.fileCount} file(s) and ${d.lines} lines. ${symbols.length ? `Key symbols: ${symbols.slice(0, 4).join(', ')}.` : 'No public symbols detected.'}`;
    pushCard({
      id: `card-${slug(d.name)}`,
      slug: `card-${slug(d.name)}`,
      title,
      summary,
      body: [
        `# ${title}`,
        '',
        summary,
        '',
        `## ${ru ? 'Связанные файлы' : 'Related Files'}`,
        ...dirFiles.slice(0, 12).map((f) => `- \`${f.rel}\``),
        ...(symbols.length ? ['', `## ${ru ? 'Символы' : 'Symbols'}`, ...symbols.slice(0, 12).map((s) => `- \`${s}\``)] : []),
      ].join('\n'),
      tags: [ru ? 'архитектура' : 'architecture', d.name.toLowerCase()],
      links: [`page:module-${slug(d.name)}`, 'page:architecture'],
      relatedFiles: dirFiles.slice(0, 12).map((f) => f.rel),
    });
  }
  const rootFiles = files.filter((f) => !f.rel.includes('/'));
  if (rootFiles.length > 0 || cards.length === 0) {
    const rels = rootFiles.map((f) => f.rel);
    const title = ru ? `Корневые файлы ${name}` : `Root files of ${name}`;
    const summary = ru
      ? `В корне репозитория ${name} находятся ${rootFiles.length} файл(ов): ${rels.slice(0, 6).join(', ')}.`
      : `${name} keeps ${rootFiles.length} top-level file(s): ${rels.slice(0, 6).join(', ')}.`;
    pushCard({
      id: 'card-root-files',
      slug: 'card-root-files',
      title,
      summary,
      body: [
        `# ${title}`,
        '',
        summary,
        '',
        `## ${ru ? 'Файлы' : 'Files'}`,
        ...rootFiles.slice(0, 15).map((f) => `- \`${f.rel}\``),
      ].join('\n'),
      tags: [ru ? 'обзор' : 'overview', 'root'],
      links: ['page:overview', 'page:setup'],
      relatedFiles: rels.slice(0, 15),
    });
  }
  if (pkg) {
    const deps = Object.keys(pkg.dependencies || {}).slice(0, 8);
    pushCard({
      id: 'card-dependencies',
      slug: 'card-dependencies',
      title: ru ? 'Зависимости и скрипты' : 'Dependencies & Scripts',
      summary: ru
        ? `Пакет ${pkg.name || name}${pkg.version ? ` версии ${pkg.version}` : ''}; зависимостей: ${Object.keys(pkg.dependencies || {}).length}, скриптов: ${Object.keys(pkg.scripts || {}).length}.`
        : `Package ${pkg.name || name}${pkg.version ? ` ${pkg.version}` : ''}; ${Object.keys(pkg.dependencies || {}).length} dependencies and ${Object.keys(pkg.scripts || {}).length} scripts.`,
      body: [
        `# ${ru ? 'Зависимости и скрипты' : 'Dependencies & Scripts'}`,
        '',
        ...(deps.length ? [...deps.map((d) => `- \`${d}\` — ${pkg.dependencies[d]}`)] : [ru ? 'Зависимостей нет.' : 'No dependencies.']),
        '',
        ...Object.entries(pkg.scripts || {}).slice(0, 8).map(([k, v]) => `- \`npm run ${k}\`: \`${String(v).slice(0, 100)}\``),
      ].join('\n'),
      tags: [ru ? 'зависимости' : 'dependencies', 'scripts'],
      links: ['page:setup'],
      relatedFiles: ['package.json'],
    });
  }
  return { pages, cards, language, summaryText };
}

function slug(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'item';
}

export function parseCardsJson(raw) {
  let data = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error('cards.json is not valid JSON');
    }
  }
  if (!Array.isArray(data)) throw new Error('cards.json must be an array');
  const out = [];
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const c = item;
    if (typeof c.id !== 'string' || typeof c.title !== 'string' || typeof c.summary !== 'string') continue;
    out.push({
      id: c.id,
      slug: typeof c.slug === 'string' ? c.slug : slug(c.id),
      title: c.title,
      summary: c.summary,
      body: typeof c.body === 'string' ? c.body : '',
      tags: Array.isArray(c.tags) ? c.tags.map(String).filter(Boolean) : [],
      links: Array.isArray(c.links) ? c.links.map(String).filter(Boolean) : [],
      relatedFiles: Array.isArray(c.relatedFiles) ? c.relatedFiles.map(String).filter(Boolean) : [],
      commit: typeof c.commit === 'string' ? c.commit : undefined,
      pinned: Boolean(c.pinned),
      updatedAt: typeof c.updatedAt === 'string' ? c.updatedAt : new Date(0).toISOString(),
      version: Number.isInteger(c.version) ? c.version : 1,
      history: Array.isArray(c.history) ? c.history : [],
    });
  }
  return out;
}

const SEARCH_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'how', 'does', 'what', 'why', 'when', 'where', 'who', 'this', 'that', 'these', 'those',
  'from', 'into', 'about', 'work', 'works', 'using', 'use', 'are', 'was', 'were', 'will', 'can', 'could', 'should',
  'you', 'your', 'our', 'its', 'their', 'have', 'has', 'had', 'not', 'but', 'all', 'any', 'one', 'two', 'find', 'show',
  'explain', 'summarize', 'summary', 'please', 'repo', 'repository', 'wiki', 'card', 'cards', 'page', 'pages',
  'как', 'что', 'где', 'для', 'это', 'этот', 'эта', 'про', 'или', 'при', 'над', 'под', 'без', 'все', 'есть', 'быть',
  'покажи', 'найди', 'объясни', 'карточка', 'карточки', 'страница', 'репозиторий',
]);

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9а-яё_]+/i)
    .filter((t) => t.length >= 3 && !SEARCH_STOP_WORDS.has(t));
}

export function makeSnippet(text, terms, maxLen = 180) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (terms.length === 0) return clean.slice(0, maxLen);
  const lower = clean.toLowerCase();
  let pos = -1;
  for (const term of terms) {
    const idx = lower.indexOf(term);
    if (idx >= 0 && (pos < 0 || idx < pos)) pos = idx;
  }
  if (pos < 0) return clean.slice(0, maxLen);
  const start = Math.max(0, pos - 40);
  const end = Math.min(clean.length, start + maxLen);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end)}${end < clean.length ? '…' : ''}`;
}

/**
 * Local search over Wiki pages and knowledge cards. docs: [{ repoSlug, repoName, type:'page'|'card',
 * id, title, summary, text, tags?, relatedFiles? }].
 */
export function searchWikiDocs(docs, query, opts = {}) {
  const terms = tokenize(query);
  if (terms.length === 0) return [];
  const limit = Math.max(1, Math.min(50, Number(opts.limit) || 8));
  const repoSlug = opts.repoSlug ? String(opts.repoSlug) : '';
  const hits = [];
  for (const doc of docs) {
    if (repoSlug && doc.repoSlug !== repoSlug) continue;
    const title = String(doc.title || '').toLowerCase();
    const summary = String(doc.summary || '').toLowerCase();
    const body = String(doc.text || doc.body || '').toLowerCase();
    const tags = (doc.tags || []).map((t) => String(t).toLowerCase());
    let score = 0;
    for (const term of terms) {
      if (title.includes(term)) score += 6;
      if (tags.some((t) => t.includes(term))) score += 3;
      if (summary.includes(term)) score += 2;
      const idx = body.indexOf(term);
      if (idx >= 0) {
        score += 1;
        const occurrences = body.split(term).length - 1;
        score += Math.min(4, occurrences - 1);
      }
    }
    if (score <= 0) continue;
    hits.push({
      type: doc.type,
      repoSlug: doc.repoSlug,
      repoName: doc.repoName,
      id: doc.id,
      title: doc.title,
      summary: doc.summary,
      tags: doc.tags || [],
      relatedFiles: doc.relatedFiles || [],
      score,
      snippet: makeSnippet(doc.type === 'card' ? doc.text || doc.summary : doc.text, terms),
    });
  }
  return hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit);
}

/** Line diff (LCS for ≤400 lines per side, prefix/suffix fallback for huge documents). */
export function diffLines(prevText, nextText) {
  const a = String(prevText || '').split(/\r?\n/);
  const b = String(nextText || '').split(/\r?\n/);
  if (a.length * b.length > 160000) {
    const added = b.filter((l) => !a.includes(l));
    const removed = a.filter((l) => !b.includes(l));
    return { added, removed, unchanged: Math.min(a.length, b.length) - removed.length };
  }
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const added = [];
  const removed = [];
  let unchanged = 0;
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      unchanged += 1;
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      removed.push(a[i]);
      i += 1;
    } else {
      added.push(b[j]);
      j += 1;
    }
  }
  while (i < n) removed.push(a[i++]);
  while (j < m) added.push(b[j++]);
  return { added, removed, unchanged };
}

export function sha256Text(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}
