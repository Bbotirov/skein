// S25: fast read-only search over the task folder — `grep` (content) and `glob` (file names).
// Uses the bundled ripgrep (SKEIN_RG_PATH → resources/bin/rg.exe) and falls back to a plain Node walk when it is missing.
// Every path is resolved inside SKEIN_WORKSPACE; anything outside is refused.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runStdioMcpServer } from './mcp-stdio.mjs';

const WORKSPACE = path.resolve(process.env.SKEIN_WORKSPACE || process.cwd());
const RG = process.env.SKEIN_RG_PATH && fs.existsSync(process.env.SKEIN_RG_PATH) ? path.resolve(process.env.SKEIN_RG_PATH) : null;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.venv', 'venv', '__pycache__', 'target', '.cache', 'coverage']);
const MAX_LINE = 300;
/** rg honours .gitignore; these are skipped even in folders without one (fresh clones, plain folders). */
const RG_SKIP = [...SKIP_DIRS].flatMap((d) => ['--glob', `!${d}/`]);

const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
const rel = (abs) => path.relative(WORKSPACE, abs).replace(/\\/g, '/') || '.';

export function resolveInside(root, input) {
  const target = path.resolve(root, String(input || '.'));
  const r = norm(path.relative(root, target));
  if (r.startsWith('..') || path.isAbsolute(r)) throw new Error(`path is outside the task folder: ${input}`);
  return target;
}

/** Minimal glob → RegExp: `**`, `*`, `?`, `{a,b}`; a pattern without `/` matches the base name. */
export function globToRegExp(glob) {
  let re = '';
  let i = 0;
  let inBrace = false;
  while (i < glob.length) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        re += glob[i + 2] === '/' ? '(?:.*/)?' : '.*';
        i += glob[i + 2] === '/' ? 3 : 2;
        continue;
      }
      re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') {
      inBrace = true;
      re += '(?:';
    } else if (c === '}' && inBrace) {
      inBrace = false;
      re += ')';
    } else if (c === ',' && inBrace) re += '|';
    else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
    i += 1;
  }
  return new RegExp(`^${re}$`, process.platform === 'win32' ? 'i' : '');
}

function globMatcher(globs) {
  const list = (Array.isArray(globs) ? globs : globs ? [globs] : []).map(String).filter(Boolean);
  if (!list.length) return () => true;
  const compiled = list.map((g) => ({ re: globToRegExp(g), base: !g.includes('/') }));
  return (relPath) => compiled.some(({ re, base }) => re.test(base ? relPath.split('/').pop() : relPath));
}

function* walk(dir, signal) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (signal?.aborted) return;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) yield* walk(abs, signal);
    } else if (e.isFile()) yield abs;
  }
}

function runRg(args, { signal, maxLines }) {
  return new Promise((resolve, reject) => {
    const child = spawn(RG, args, { cwd: WORKSPACE, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const lines = [];
    let buf = '';
    let truncated = false;
    let stderr = '';
    const onAbort = () => child.kill();
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      const parts = buf.split(/\r?\n/);
      buf = parts.pop() ?? '';
      for (const line of parts) {
        if (lines.length >= maxLines) {
          truncated = true;
          child.kill();
          break;
        }
        lines.push(line);
      }
    });
    child.stderr.on('data', (d) => {
      stderr += String(d);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (buf && lines.length < maxLines) lines.push(buf);
      if (signal?.aborted) return reject(new Error('cancelled'));
      // 0 = matches, 1 = no matches, 2 = error (but rg still prints what it found, e.g. unreadable files).
      if (code === 2 && !lines.length && !truncated) return reject(new Error(stderr.trim() || 'ripgrep failed'));
      resolve({ lines, truncated });
    });
  });
}

/** No path argument for the whole folder, so rg prints `src/a.ts` rather than `./src/a.ts`. */
const rgTarget = (root) => (norm(root) === norm(WORKSPACE) ? [] : ['--', path.relative(WORKSPACE, root)]);

const clip = (s) => (s.length > MAX_LINE ? `${s.slice(0, MAX_LINE)}…` : s);

async function grep(args, { signal }) {
  const pattern = String(args.pattern ?? '');
  if (!pattern) throw new Error('pattern is required');
  const root = resolveInside(WORKSPACE, args.path);
  const mode = ['content', 'files', 'count'].includes(args.output_mode) ? args.output_mode : 'content';
  const max = Math.min(Math.max(Number(args.max_results) || 200, 1), 1000);
  const context = Math.min(Math.max(Number(args.context) || 0, 0), 5);
  const globs = Array.isArray(args.glob) ? args.glob : args.glob ? [args.glob] : [];

  if (RG) {
    const rgArgs = ['--no-heading', '--with-filename', '--color', 'never', '--no-messages', '--path-separator', '/', ...RG_SKIP];
    if (args.ignore_case) rgArgs.push('-i');
    if (args.fixed_strings) rgArgs.push('-F');
    for (const g of globs) rgArgs.push('--glob', String(g));
    if (mode === 'files') rgArgs.push('-l');
    else if (mode === 'count') rgArgs.push('-c');
    else {
      rgArgs.push('-n', '--max-columns', String(MAX_LINE), '--max-columns-preview');
      if (context) rgArgs.push('-C', String(context));
    }
    rgArgs.push('-e', pattern, ...rgTarget(root));
    const { lines, truncated } = await runRg(rgArgs, { signal, maxLines: max });
    return format(lines.map(clip), truncated, max, 'ripgrep');
  }

  let re;
  try {
    re = new RegExp(args.fixed_strings ? pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : pattern, args.ignore_case ? 'i' : '');
  } catch (err) {
    throw new Error(`bad regex: ${err.message}`);
  }
  const match = globMatcher(globs);
  const out = [];
  let truncated = false;
  const files = fs.statSync(root).isFile() ? [root] : walk(root, signal);
  for (const file of files) {
    const r = rel(file);
    if (!match(r)) continue;
    let text;
    try {
      const st = fs.statSync(file);
      if (st.size > 4 * 1024 * 1024) continue;
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    if (text.includes('\u0000')) continue;
    const lines = text.split(/\r?\n/);
    const hits = [];
    lines.forEach((line, idx) => {
      if (re.test(line)) hits.push(idx);
    });
    if (!hits.length) continue;
    if (mode === 'files') out.push(r);
    else if (mode === 'count') out.push(`${r}:${hits.length}`);
    else {
      for (const idx of hits) {
        for (let k = Math.max(0, idx - context); k <= Math.min(lines.length - 1, idx + context); k += 1) {
          out.push(`${r}${k === idx ? ':' : '-'}${k + 1}${k === idx ? ':' : '-'}${clip(lines[k])}`);
        }
      }
    }
    if (out.length >= max) {
      truncated = true;
      out.length = max;
      break;
    }
  }
  return format(out, truncated, max, 'node');
}

function format(lines, truncated, max, engine) {
  if (!lines.length) return `No matches (engine: ${engine}).`;
  const head = truncated ? `First ${max} results (more exist — narrow the pattern, path or glob). engine: ${engine}` : `${lines.length} result(s). engine: ${engine}`;
  return `${head}\n${lines.join('\n')}`;
}

async function glob(args, { signal }) {
  const pattern = String(args.pattern ?? '');
  if (!pattern) throw new Error('pattern is required');
  const root = resolveInside(WORKSPACE, args.path);
  const max = Math.min(Math.max(Number(args.max_results) || 200, 1), 2000);
  let files;
  let engine = 'node';
  if (RG) {
    engine = 'ripgrep';
    const { lines } = await runRg(['--files', '--color', 'never', '--no-messages', '--path-separator', '/', ...RG_SKIP, '--glob', pattern, ...rgTarget(root)], {
      signal,
      maxLines: 20_000,
    });
    files = lines.filter(Boolean).map((l) => path.resolve(WORKSPACE, l));
  } else {
    const match = globMatcher(pattern);
    files = [];
    for (const f of walk(root, signal)) {
      const r = path.relative(root, f).replace(/\\/g, '/');
      if (match(r)) files.push(f);
      if (files.length >= 20_000) break;
    }
  }
  const withTime = files.map((f) => {
    let t = 0;
    try {
      t = fs.statSync(f).mtimeMs;
    } catch {
      t = 0;
    }
    return { f, t };
  });
  withTime.sort((a, b) => b.t - a.t || a.f.localeCompare(b.f));
  const shown = withTime.slice(0, max).map(({ f }) => rel(f));
  if (!shown.length) return `No files match ${pattern} (engine: ${engine}).`;
  const head = withTime.length > max ? `${max} of ${withTime.length} files, newest first. engine: ${engine}` : `${shown.length} file(s), newest first. engine: ${engine}`;
  return `${head}\n${shown.join('\n')}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runStdioMcpServer({
    name: 'grep',
    tools: [
      {
        name: 'grep',
        description:
          'Search file contents in the task folder with ripgrep (regex). Respects .gitignore. Use instead of shell grep/findstr. output_mode: content (path:line:text, default), files (paths only) or count.',
        inputSchema: {
          type: 'object',
          properties: {
            pattern: { type: 'string', description: 'Regular expression (Rust regex syntax; set fixed_strings for a literal)' },
            path: { type: 'string', description: 'File or folder relative to the task folder (default: the whole folder)' },
            glob: { type: 'string', description: 'Limit to files matching a glob, e.g. "*.ts" or "src/**/*.tsx"' },
            ignore_case: { type: 'boolean' },
            fixed_strings: { type: 'boolean' },
            context: { type: 'number', description: 'Lines of context around each match (0–5)' },
            output_mode: { type: 'string', enum: ['content', 'files', 'count'] },
            max_results: { type: 'number', description: 'Maximum output lines (default 200, max 1000)' },
          },
          required: ['pattern'],
        },
      },
      {
        name: 'glob',
        description: 'Find files by name pattern in the task folder (e.g. "**/*.test.ts"), newest first. Respects .gitignore.',
        inputSchema: {
          type: 'object',
          properties: {
            pattern: { type: 'string', description: 'Glob pattern, e.g. "**/*.md" or "src/**/index.{ts,tsx}"' },
            path: { type: 'string', description: 'Folder relative to the task folder' },
            max_results: { type: 'number', description: 'Maximum files (default 200)' },
          },
          required: ['pattern'],
        },
      },
    ],
    handlers: { grep, glob },
  });
}

export { grep, glob };
