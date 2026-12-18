// S22d E2E: stage 4 parity — J Petdex packages, K skill evolution, M artifact plus, M2 Repo Wiki + Knowledge Cards.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { _electron as electron } from '../ui/node_modules/@playwright/test/index.mjs';
import { startNewMockTaskSteady } from './lib/menu.mjs';
import { startShortcutHygiene } from './lib/shortcut-hygiene.mjs';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'ui', 'desktop');
const SHOTS_DIR = path.join(REPO_ROOT, 'docs', 'shots');
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s22d', `run-${Date.now()}`);
const GOOSE_ROOT = path.join(TMP_ROOT, 'goose-root');
const USER_DATA_DIR = path.join(TMP_ROOT, 'user-data');
const GOOSE_BINARY =
  process.env.GOOSE_BINARY?.trim() || path.join(os.homedir(), '.local', 'bin', 'goose.exe');
const QODER_VIBE_APP_DIR = path.join(path.dirname(REPO_ROOT), 'qoder-vibe-app');

let electronExecutable = '';
try {
  electronExecutable = require(path.join(REPO_ROOT, 'ui', 'node_modules', 'electron'));
} catch {
  electronExecutable = path.join(REPO_ROOT, 'ui', 'node_modules', 'electron', 'dist', 'electron.exe');
}
const requireDocsReader = createRequire(path.join(DESKTOP_DIR, 'resources', 'mcp-servers', 'docs-reader', 'package.json'));
const JSZip = requireDocsReader('jszip');

const ONLY = (process.env.S22D_ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (id) => ONLY.length === 0 || ONLY.includes(id);

const log = (...args) => console.log('[S22D-E2E]', ...args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function poll(fn, { timeoutMs = 30000, intervalMs = 150, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const val = await fn();
      if (val) return val;
    } catch (err) {
      lastErr = err;
    }
    await sleep(intervalMs);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}${lastErr ? `: ${lastErr.message}` : ''}`);
}

function powershell(command) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `${command}; exit 0`], {
    encoding: 'utf8',
    windowsHide: true,
  }).trim();
}

function getChildGoosePids(parentPid) {
  if (process.platform !== 'win32' || !parentPid) return [];
  const raw = powershell(
    `Get-CimInstance Win32_Process -Filter "Name='goose.exe' AND ParentProcessId=${Number(parentPid)}" | ForEach-Object { $_.ProcessId }`,
  );
  return raw.split(/\s+/).map(Number).filter((n) => n > 0);
}

function snapshotDir(dir) {
  if (!fs.existsSync(dir)) return { dir, exists: false, files: [] };
  const files = [];
  const walk = (cur) => {
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) walk(full);
      else {
        const st = fs.statSync(full);
        files.push({ rel: path.relative(dir, full).replace(/\\/g, '/'), size: st.size, mtimeMs: Math.round(st.mtimeMs) });
      }
    }
  };
  walk(dir);
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  return { dir, exists: true, files };
}

function snapshotUserGooseDirs() {
  return [snapshotDir(path.join(process.env.APPDATA ?? '', 'Block', 'goose')), snapshotDir(path.join(os.homedir(), '.config', 'goose'))];
}

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function hasUtf8Bom(filePath) {
  const buf = fs.readFileSync(filePath);
  return buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
}

function contentToText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((part) => (typeof part === 'string' ? part : part?.text ?? '')).join(' ');
  return '';
}

function pickToolSpec(tools, candidates) {
  if (!Array.isArray(tools)) return null;
  const normalized = tools
    .map((t) => {
      if (!t || typeof t !== 'object') return null;
      const fn = t.type === 'function' && t.function && typeof t.function === 'object' ? t.function : t;
      const name = typeof fn.name === 'string' ? fn.name : '';
      return name ? { name } : null;
    })
    .filter(Boolean);
  for (const cand of candidates) {
    const exact = normalized.find((t) => t.name.toLowerCase() === cand.toLowerCase());
    if (exact) return exact;
  }
  for (const cand of candidates) {
    const suffix = normalized.find((t) => t.name.toLowerCase().endsWith(`__${cand.toLowerCase()}`));
    if (suffix) return suffix;
  }
  return null;
}

function toolOrFail(body, candidates) {
  const spec = pickToolSpec(body.tools, candidates);
  if (!spec) throw new Error(`mock: none of ${candidates.join(', ')} in ${(body.tools ?? []).map((t) => t?.function?.name).join(', ')}`);
  return spec.name;
}

function startMockOpenAiServer(handlers) {
  const stats = { chatHits: 0, toolNamesSeen: [] };
  let callCounter = 0;
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '').split('?')[0];
    if (req.method === 'GET' && urlPath === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'e2e-mock-model' }] }));
      return;
    }
    if (req.method !== 'POST' || urlPath !== '/v1/chat/completions') {
      res.writeHead(404);
      res.end();
      return;
    }
    stats.chatHits += 1;
    let raw = '';
    req.on('data', (c) => (raw += c.toString('utf8')));
    req.on('end', () => {
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        body = {};
      }
      if (body.stream === false) {
        const msgs = Array.isArray(body.messages) ? body.messages : [];
        const allText = msgs.map((m) => contentToText(m.content)).join('\n');
        const content = allText.includes('SKEIN_WIKI_SUMMARY')
          ? 'Repo Wiki BYOK summary: a small local mock repository with a reusable src module and docs.'
          : 'S22d Task';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'chatcmpl-nonstream', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 } }));
        return;
      }
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const lastUserIdx = messages.map((m) => m.role).lastIndexOf('user');
      const toolTurns = lastUserIdx >= 0 ? messages.slice(lastUserIdx + 1).filter((m) => m.role === 'tool') : [];
      const userMessages = messages.filter((m) => m.role === 'user');
      const userText = contentToText(userMessages[userMessages.length - 1]?.content);
      const toolText = toolTurns.map((m) => contentToText(m.content)).join('\n');
      if (Array.isArray(body.tools)) {
        for (const t of body.tools) {
          const name = t?.function?.name ?? t?.name;
          if (typeof name === 'string' && !stats.toolNamesSeen.includes(name)) stats.toolNamesSeen.push(name);
        }
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
      const reply = {
        tool(name, args) {
          callCounter += 1;
          res.write(`data: ${JSON.stringify({ id: `cmpl-${callCounter}`, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id: `call_${callCounter}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: 'tool_calls' }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ id: `cmpl-u-${callCounter}`, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [], usage: { prompt_tokens: 40, completion_tokens: 10, total_tokens: 50 } })}\n\n`);
          res.write('data: [DONE]\n\n');
          res.end();
        },
        text(text) {
          res.write(`data: ${JSON.stringify({ id: `cmpl-done-${++callCounter}`, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: 'stop' }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ id: `cmpl-usage-${callCounter}`, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [], usage: { prompt_tokens: 40, completion_tokens: 15, total_tokens: 55 } })}\n\n`);
          res.write('data: [DONE]\n\n');
          res.end();
        },
      };
      for (const [marker, handler] of Object.entries(handlers)) {
        if (userText.includes(marker)) {
          try {
            handler({ body, userText, toolText, toolTurns, stats, reply, messages });
          } catch (err) {
            reply.text(`S22D_MOCK_HANDLER_ERROR ${err instanceof Error ? err.message : String(err)}`);
          }
          return;
        }
      }
      reply.text('S22D_MOCK_OK');
    });
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}/v1`, stats });
    });
  });
}

async function launchQoderApp(extraEnv = {}) {
  const errors = [];
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.QODER_E2E_MOCK_URL;
  Object.assign(env, {
    GOOSE_PATH_ROOT: GOOSE_ROOT,
    GOOSE_DISABLE_KEYRING: '1',
    QODER_USER_DATA_DIR: USER_DATA_DIR,
    GOOSE_BINARY,
    QODER_E2E: '1',
    QODER_SHOTS_DIR: SHOTS_DIR,
    SKEIN_WIKI_STEP_DELAY_MS: '240',
    ...extraEnv,
  });
  const electronApp = await electron.launch({ executablePath: electronExecutable, args: [DESKTOP_DIR, `--user-data-dir=${USER_DATA_DIR}`], env, timeout: 45000 });
  const attachWatchers = (page) => {
    page.on('pageerror', (err) => errors.push(`pageerror(${page.url()}): ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error(${page.url()}): ${msg.text()}`);
    });
  };
  for (const w of electronApp.windows()) attachWatchers(w);
  electronApp.on('window', attachWatchers);
  const mainPage = await poll(
    async () => electronApp.windows().find((w) => w.url() && !w.url().startsWith('devtools://') && !w.url().includes('surface=')),
    { timeoutMs: 30000, label: 'main Electron window' },
  );
  await mainPage.waitForLoadState('domcontentloaded');
  mainPage.setDefaultTimeout(15000);
  await mainPage.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 30000 });
  await poll(async () => (await mainPage.evaluate(() => window.qoder.engine.getStatus())).running === true, { timeoutMs: 30000, label: 'Goose ACP running' });
  return { electronApp, mainPage, errors };
}

async function closeAndVerifyCleanExit(electronApp, label) {
  const appPid = electronApp.process()?.pid ?? null;
  await electronApp.close().catch(() => undefined);
  await poll(() => getChildGoosePids(appPid).length === 0, { timeoutMs: 10000, intervalMs: 200, label: `0 lingering goose.exe for ${label}` });
}

async function setWindowSize(electronApp, width, height) {
  await electronApp.evaluate(
    async ({ BrowserWindow, screen }, { w, h }) => {
      const win =
        BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible() && x.getTitle() === 'Skein' && !x.webContents.getURL().includes('surface=')) ??
        BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible() && x.getBounds().width > 600);
      if (win) {
        const area = screen.getDisplayMatching(win.getBounds()).workAreaSize;
        win.setContentSize(Math.min(area.width, w), Math.min(area.height, h));
      }
    },
    { w: width, h: height },
  );
  await sleep(220);
}

async function closeRightDockDrawerIfOpen(page) {
  const closeBtn = page.locator('[data-testid="right-dock-drawer-close"]');
  if ((await closeBtn.count()) > 0 && (await closeBtn.first().isVisible())) {
    await closeBtn.first().click();
    await closeBtn.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => undefined);
  }
}

async function sendPromptFromComposer(page, text) {
  await closeRightDockDrawerIfOpen(page);
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await ta.waitFor({ state: 'visible', timeout: 10000 });
  await ta.fill(text);
  const sendBtn = page.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Send"], [aria-label="Send message"])');
  await sendBtn.waitFor({ state: 'visible', timeout: 5000 });
  await sendBtn.click();
}

async function waitTurnIdle(page, timeoutMs = 45000) {
  await poll(
    async () => {
      const stopCount = await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').count();
      const approvalCount = await page.locator('[data-testid="approval-allow-once"]').count();
      const askUserCount = await page.locator('[data-testid="ask-user-modal"]').count();
      return stopCount === 0 && approvalCount === 0 && askUserCount === 0;
    },
    { timeoutMs, intervalMs: 150, label: 'turn idle' },
  );
}

async function sendAndWait(page, text, expected, timeoutMs = 60000) {
  const before = await page.locator('main').innerText().then((s) => (s.includes(expected) ? 1 : 0));
  await sendPromptFromComposer(page, text);
  try {
    await poll(
      async () => {
        const txt = await page.locator('main').innerText().catch(() => '');
        return txt.split(expected).length - 1 > before;
      },
      { timeoutMs, intervalMs: 150, label: `reply containing "${expected}"` },
    );
  } catch (err) {
    const tail = (await page.locator('main').innerText().catch(() => '')).slice(-600).replace(/\s+/g, ' ');
    throw new Error(`${err instanceof Error ? err.message : String(err)} | main tail: ${tail}`);
  }
  await waitTurnIdle(page, timeoutMs);
}

async function shot(page, name) {
  await sleep(350);
  const file = await page.evaluate((n) => window.qoder.app.capturePage(n), name);
  assert.ok(fs.existsSync(file), `${name} screenshot should exist`);
  return file;
}

async function setZoom(page, electronApp, zoom) {
  await electronApp.evaluate(({ BrowserWindow }, z) => {
    const win = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible() && !x.webContents.getURL().includes('surface='));
    if (win) win.webContents.setZoomFactor(z);
  }, zoom);
  await sleep(250);
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await sleep(150);
}

async function openSettingsNav(page, id) {
  await page.locator('button[aria-label="Profile & Settings"]').click();
  await page.locator('.menu-popup button', { hasText: 'Settings' }).click();
  await page.locator(`[data-testid="settings-nav-${id}"]`).click();
  await sleep(200);
}

// ---------------------------------------------------------------------------
// Fixtures: PNG sprite sheets (useful colours per cell so rows/cols are visible)
// ---------------------------------------------------------------------------
function crc32(buf) {
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n += 1) {
    let c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildPngPixels(width, height, pixelFn) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  let off = 0;
  for (let y = 0; y < height; y += 1) {
    raw[off++] = 0;
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixelFn(x, y);
      raw[off++] = r;
      raw[off++] = g;
      raw[off++] = b;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 8×9/8×11 sheet: each cell is a coloured creature silhouette on a transparent-looking dark tile. */
function buildSpritePng(cols, rows, cw, ch, hueBase = 0) {
  return buildPngPixels(cols * cw, rows * ch, (x, y) => {
    const col = Math.floor(x / cw);
    const row = Math.floor(y / ch);
    const cx = (x % cw) / cw - 0.5;
    const cy = (y % ch) / ch - 0.5;
    const body = cx * cx * 4 + cy * cy * 4 < 0.62;
    if (!body) return [18, 20, 18];
    const hue = (hueBase + row * 34 + col * 7) % 360;
    const r = Math.round(128 + 110 * Math.cos((hue * Math.PI) / 180));
    const g = Math.round(128 + 110 * Math.cos(((hue + 120) * Math.PI) / 180));
    const b = Math.round(110 + 100 * Math.cos(((hue + 240) * Math.PI) / 180));
    return [Math.max(0, Math.min(255, r)), Math.max(0, Math.min(255, g)), Math.max(0, Math.min(255, b))];
  });
}

function writePng(pathname, buf) {
  fs.mkdirSync(path.dirname(pathname), { recursive: true });
  fs.writeFileSync(pathname, buf);
}

async function createPetdexFixtures(root) {
  const validDir = path.join(root, 'petdex-star-puff');
  fs.mkdirSync(validDir, { recursive: true });
  fs.writeFileSync(path.join(validDir, 'pet.json'), JSON.stringify({ name: 'Star Puff', displayName: 'Star Puff', spriteVersionNumber: 1 }, null, 2));
  writePng(path.join(validDir, 'spritesheet.png'), buildSpritePng(8, 9, 48, 52, 10));

  const v2Dir = path.join(root, 'petdex-lunar-cat-src');
  fs.mkdirSync(v2Dir, { recursive: true });
  fs.writeFileSync(path.join(v2Dir, 'pet.json'), JSON.stringify({ name: 'Lunar Cat', displayName: 'Lunar Cat', spriteVersionNumber: 2 }, null, 2));
  writePng(path.join(v2Dir, 'spritesheet.png'), buildSpritePng(8, 11, 48, 52, 190));
  const zip = new JSZip();
  zip.file('lunar-cat/pet.json', fs.readFileSync(path.join(v2Dir, 'pet.json')));
  zip.file('lunar-cat/spritesheet.png', fs.readFileSync(path.join(v2Dir, 'spritesheet.png')));
  const zipPath = path.join(root, 'lunar-cat.zip');
  fs.writeFileSync(zipPath, await zip.generateAsync({ type: 'nodebuffer' }));

  const brokenDir = path.join(root, 'petdex-broken');
  fs.mkdirSync(brokenDir, { recursive: true });
  fs.writeFileSync(path.join(brokenDir, 'pet.json'), JSON.stringify({ name: 'Broken Pet', displayName: 'Broken Pet', spriteVersionNumber: 1 }, null, 2));
  writePng(path.join(brokenDir, 'spritesheet.png'), buildSpritePng(8, 7, 48, 52, 300));

  return { validDir, v2Dir, zipPath, brokenDir };
}

function buildMockHandlers(state) {
  const prep = (done) => ({ body, toolTurns, reply }) => {
    const n = toolTurns.length;
    if (n < 2) {
      reply.tool(toolOrFail(body, ['event_stream_status', 'record__event_stream_status']), {});
      return;
    }
    reply.text(done);
  };
  const wikiUse = (prefix) => ({ messages, reply }) => {
    const all = messages.map((m) => contentToText(m.content)).join('\n');
    const idx = all.indexOf('SKEIN_WIKI_SOURCE: ');
    let source = 'none';
    if (idx >= 0) {
      const rest = all.slice(idx + 'SKEIN_WIKI_SOURCE: '.length);
      source = rest.split(']')[0].split('\n')[0].trim();
    }
    reply.text(`${prefix} ${source}`);
  };
  return {
    S22D_START: ({ reply }) => reply.text('S22D_STARTED'),
    S22D_SKILL_PREP_A: prep('S22D_SKILL_PREP_A_DONE workflow recorded'),
    S22D_SKILL_PREP_B: prep('S22D_SKILL_PREP_B_DONE workflow recorded'),
    S22D_SKILL_PREP_C: prep('S22D_SKILL_PREP_C_DONE workflow recorded'),
    S22D_WIKI_ON_TEST: wikiUse('S22D_WIKI_ON_RESULT'),
    S22D_WIKI_OFF_TEST: wikiUse('S22D_WIKI_OFF_RESULT'),
  };
}

// ---------------------------------------------------------------------------
// Mock repositories for Repo Wiki + Knowledge Cards
// ---------------------------------------------------------------------------
function createWikiMockRepo(root) {
  const repoDir = path.join(root, 'mock-repo');
  fs.mkdirSync(path.join(repoDir, 'src', 'core'), { recursive: true });
  fs.mkdirSync(path.join(repoDir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(repoDir, '.gitignore'), 'ignored.txt\n*.log\n');
  fs.writeFileSync(
    path.join(repoDir, 'README.md'),
    '# Mock Repo\n\nA small local repository used to verify the Repo Wiki generator and Knowledge Cards.\n',
  );
  fs.writeFileSync(
    path.join(repoDir, 'package.json'),
    JSON.stringify({ name: 'mock-repo', version: '0.9.0', dependencies: { react: '^19.0.0' }, scripts: { build: 'node build.mjs', test: 'vitest run' } }, null, 2),
  );
  fs.writeFileSync(
    path.join(repoDir, 'src', 'index.ts'),
    'export function startApp() { return true; }\nexport class AppShell { render() { return null; } }\n',
  );
  fs.writeFileSync(
    path.join(repoDir, 'src', 'core', 'billing.ts'),
    'export function calculateInvoiceTotal(items: number[]) { return items.reduce((a, b) => a + b, 0); }\nexport interface Invoice { id: string; total: number }\n',
  );
  fs.writeFileSync(path.join(repoDir, 'docs', 'guide.md'), '# Guide\n\nBilling and invoices are handled by the core module.\n');
  // Fake secrets that must never be indexed: .env is secret, ignored.txt is gitignored.
  fs.writeFileSync(path.join(repoDir, '.env'), 'API_KEY=s22d_fake_secret_value_123456\n');
  fs.writeFileSync(path.join(repoDir, 'ignored.txt'), 'S22D_IGNORED_TOKEN_SHOULD_NOT_BE_INDEXED\n');
  const git = (...args) => execFileSync('git', ['-C', repoDir, ...args], { stdio: 'ignore', windowsHide: true });
  git('init');
  git('config', 'user.email', 's22d@example.test');
  git('config', 'user.name', 'S22D E2E');
  git('add', '.gitignore', 'README.md', 'package.json', 'src', 'docs');
  git('commit', '-m', 'init mock repo');
  const emptyDir = path.join(root, 'not-generated-repo');
  fs.mkdirSync(emptyDir, { recursive: true });
  fs.writeFileSync(path.join(emptyDir, 'README.md'), '# Not generated yet\n');
  return { repoDir, emptyDir };
}

// ---------------------------------------------------------------------------
// Block J: Petdex packages
// ---------------------------------------------------------------------------
async function scenarioJPetdex(ctx) {
  const { mainPage: page, electronApp, petFixtures } = ctx;
  log('Scenario J: Petdex packages (folder + zip import, invalid package error, select, idle/working render in PetSurface, remove)');

  await electronApp.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [globalThis.__s22dDialog || ''] });
  });
  const setDialog = (p) => electronApp.evaluate((_e, target) => { globalThis.__s22dDialog = target; }, p);

  await openSettingsNav(page, 'desktopPet');
  await page.locator('[data-testid="petdex-section"]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-testid="petdex-empty"]').waitFor({ state: 'visible', timeout: 4000 });

  // 1. Broken package → readable error, nothing installed.
  await setDialog(petFixtures.brokenDir);
  await page.locator('[data-testid="petdex-import-folder"]').click();
  const errBox = page.locator('[data-testid="petdex-error"]');
  await errBox.waitFor({ state: 'visible', timeout: 8000 });
  assert.match(await errBox.innerText(), /not divisible by 9 rows/i);
  const catAfterError = await page.evaluate(() => window.qoder.pet.catalog());
  assert.deepEqual(catAfterError.map((c) => c.id), ['qoduck']);

  // 2. Valid folder import.
  await setDialog(petFixtures.validDir);
  await page.locator('[data-testid="petdex-import-folder"]').click();
  const row = page.locator('[data-testid="petdex-row-star-puff"]');
  await row.waitFor({ state: 'visible', timeout: 8000 });
  assert.match(await row.innerText(), /Star Puff/);
  assert.match(await row.innerText(), /Petdex v1/);
  assert.match(await row.innerText(), /8×9/);
  const catalog1 = await page.evaluate(() => window.qoder.pet.catalog());
  assert.ok(catalog1.some((c) => c.id === 'petdex:star-puff' && c.version === 1 && c.source === 'petdex'));
  const installedDir = path.join(GOOSE_ROOT, 'data', 'pets', 'installed', 'star-puff');
  assert.ok(fs.existsSync(path.join(installedDir, 'pet.json')), 'installed pet.json saved');
  assert.ok(fs.existsSync(path.join(installedDir, 'spritesheet.png')), 'installed spritesheet saved');
  const appearance = JSON.parse(fs.readFileSync(path.join(installedDir, 'appearance.json'), 'utf8'));
  assert.equal(appearance.cellWidth, 48);
  assert.equal(appearance.cellHeight, 52);
  assert.match(appearance.sha256, /^[0-9a-f]{64}$/);
  const cacheFile = path.join(GOOSE_ROOT, 'data', 'pets', 'cache', `${appearance.sha256}.json`);
  assert.ok(fs.existsSync(cacheFile), 'compiled appearance cached by sha256');

  // 3. Select the Petdex pet.
  await page.locator('[data-testid="petdex-use-star-puff"]').click();
  await poll(async () => (await row.getAttribute('data-active')) === 'true', { timeoutMs: 5000, label: 'Star Puff active row' });
  await poll(async () => (await page.evaluate(() => window.qoder.settings.get())).desktopPet.appearance === 'petdex:star-puff', {
    timeoutMs: 5000,
    label: 'settings persist petdex:star-puff',
  });
  await poll(async () => (await page.evaluate(() => window.qoder.pet.getState())).activePetId === 'petdex:star-puff', {
    timeoutMs: 5000,
    label: 'pet surface switches to petdex:star-puff',
  });
  const sheet = await page.evaluate(() => window.qoder.pet.sheet('petdex:star-puff'));
  assert.equal(sheet?.ok, true);
  assert.match(sheet.dataUrl, /^data:image\/png;base64,/);

  // 4. Zip import (v2 package, 8×11 grid) + cache reuse on a second import.
  await setDialog(petFixtures.zipPath);
  await page.locator('[data-testid="petdex-import-zip"]').click();
  const row2 = page.locator('[data-testid="petdex-row-lunar-cat"]');
  await row2.waitFor({ state: 'visible', timeout: 8000 });
  assert.match(await row2.innerText(), /Petdex v2/);
  assert.match(await row2.innerText(), /8×11/);
  const zipAgain = await page.evaluate((p) => window.qoder.pet.importPetdexZip(p), petFixtures.zipPath);
  assert.equal(zipAgain.ok, true);
  assert.equal(zipAgain.cached, true, 'second import of the same zip hits the sha256 cache');

  // 5. Pet window renders Petdex idle + working rows from the spritesheet.
  await page.evaluate(() => window.qoder.pet.setEnabled(true));
  await page.evaluate(() => window.qoder.pet.setDemoActivity({ phase: 'idle', title: 'Petdex check', detail: 'Ready', activityOpen: false }));
  const petPage = await poll(
    async () => electronApp.windows().find((w) => w.url().includes('surface=pet')),
    { timeoutMs: 10000, label: 'pet surface window' },
  );
  await petPage.waitForLoadState('domcontentloaded').catch(() => undefined);
  await poll(async () => (await petPage.locator('[data-testid="pet-sprite-petdex"]').count()) > 0, { timeoutMs: 10000, label: 'Petdex sprite visible in pet surface' });
  assert.equal(await petPage.locator('[data-testid="pet-surface"]').getAttribute('data-active-pet'), 'petdex:star-puff');
  const idleRow = await petPage.locator('[data-testid="pet-sprite-petdex"]').getAttribute('data-row');
  assert.equal(idleRow, '0', 'idle maps to row 0');
  await page.evaluate(() => window.qoder.pet.setDemoActivity({ phase: 'running', title: 'Petdex check', detail: 'Running · Tool call', activityOpen: false }));
  await poll(async () => (await petPage.locator('[data-testid="pet-sprite-petdex"]').getAttribute('data-row')) === '1', { timeoutMs: 5000, label: 'working row for running phase' });
  const colA = await petPage.locator('[data-testid="pet-sprite-petdex"]').getAttribute('data-col');
  await poll(async () => (await petPage.locator('[data-testid="pet-sprite-petdex"]').getAttribute('data-col')) !== colA, { timeoutMs: 4000, label: 'idle/working frames animate across columns' });
  ctx.shots.push(await shot(page, 'S22-10-petdex-pet.png'));
  try {
    const petShot = path.join(SHOTS_DIR, 'S22-10b-petdex-window.png');
    await petPage.screenshot({ path: petShot });
    ctx.shots.push(petShot);
  } catch (err) {
    log('pet window screenshot skipped:', err instanceof Error ? err.message : String(err));
  }
  await page.evaluate(() => window.qoder.pet.setEnabled(false));
  await page.evaluate(() => window.qoder.pet.setDemoActivity({ phase: 'idle', title: 'Skein', detail: 'Ready', activityOpen: false }));

  // 6. Remove: active pet falls back to Qoduck; removing another package updates the catalog.
  await row2.locator('[data-testid="petdex-remove-lunar-cat"]').click();
  await page.locator('[data-testid="confirm-ok"]').click();
  await poll(async () => (await page.locator('[data-testid="petdex-row-lunar-cat"]').count()) === 0, { timeoutMs: 6000, label: 'Lunar Cat removed' });
  await row.locator('[data-testid="petdex-remove-star-puff"]').click();
  await page.locator('[data-testid="confirm-ok"]').click();
  await poll(async () => (await page.locator('[data-testid="petdex-row-star-puff"]').count()) === 0, { timeoutMs: 6000, label: 'Star Puff removed' });
  await poll(async () => (await page.evaluate(() => window.qoder.settings.get())).desktopPet.appearance === 'qoduck', { timeoutMs: 5000, label: 'appearance falls back to Qoduck after removing the active pet' });
  assert.equal((await page.evaluate(() => window.qoder.pet.getState())).activePetId, 'qoduck');
  assert.equal(fs.existsSync(installedDir), false, 'removed package folder is gone');
  assert.deepEqual((await page.evaluate(() => window.qoder.pet.catalog())).map((c) => c.id), ['qoduck']);
  await page.evaluate(() => window.qoder.settings.update({ desktopPet: { enabled: false } }));

  log('Scenario J PASS');
}

// ---------------------------------------------------------------------------
// Block K: Skill evolution suggestions
// ---------------------------------------------------------------------------
async function scenarioKSkillEvolution(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario K: skill evolution suggestions (heuristic card on a completed task, editable SKILL.md, Create via skills host, Dismiss, Never)');

  // Leave the Settings surface if a previous scenario ended there so the Sidebar "New Task" button is available.
  if ((await page.locator('[data-testid="new-task-drop-zone"]').count()) === 0) {
    await page.locator('.left-rail [data-testid="left-rail-new-task"]').click();
    await page.locator('[data-testid="new-task-drop-zone"]').waitFor({ state: 'visible', timeout: 6000 });
  }
  await startNewMockTaskSteady(page, { log });
  await sendAndWait(page, 'S22D_SKILL_PREP_A prepare weekly invoice report', 'S22D_SKILL_PREP_A_DONE', 60000);

  const card = page.locator('[data-testid="skill-suggestion-card"]');
  await card.waitFor({ state: 'visible', timeout: 12000 });
  const nameInput = page.locator('[data-testid="skill-suggestion-name"]');
  const descInput = page.locator('[data-testid="skill-suggestion-description"]');
  const bodyInput = page.locator('[data-testid="skill-suggestion-body"]');
  assert.equal(await nameInput.inputValue(), 's22d-skill-prep-a-prepare-weekly-invoice-rep');
  assert.match(await descInput.inputValue(), /Reusable workflow/);
  assert.match(await bodyInput.inputValue(), /Check the recording status \(×2\)/);
  assert.match(await bodyInput.inputValue(), /## Steps/);

  await nameInput.fill('invoice-report-workflow');
  await descInput.fill('Repeat the weekly invoice report workflow with the same tools.');
  await bodyInput.fill('# Weekly invoice report\n\n## Steps\n1. Check the recording status (×2)\n2. Verify the report totals\n');
  const fingerprint = await card.getAttribute('data-fingerprint');
  assert.match(String(fingerprint), /^se-[0-9a-f]{8}-4$/);
  ctx.shots.push(await shot(page, 'S22-11-skill-suggestion.png'));

  await page.locator('[data-testid="skill-suggestion-create"]').click();
  await poll(async () => (await page.locator('[data-testid="skill-suggestion-card"]').count()) === 0, {
    timeoutMs: 8000,
    label: 'suggestion card hidden after Create',
  });
  const skillMd = path.join(GOOSE_ROOT, 'data', 'skills', 'custom', 'invoice-report-workflow', 'SKILL.md');
  assert.ok(fs.existsSync(skillMd), `skill created via skills host: ${skillMd}`);
  const skillText = fs.readFileSync(skillMd, 'utf8');
  assert.match(skillText, /name: "?invoice-report-workflow"?/);
  assert.match(skillText, /Repeat the weekly invoice report workflow/);
  assert.match(skillText, /Check the recording status \(×2\)/);
  assert.ok(fs.existsSync(path.join(GOOSE_ROOT, 'config', 'skills', 'invoice-report-workflow', 'SKILL.md')), 'created skill synced to Goose skills root');
  const skills = await page.evaluate(() => window.qoder.knowledge.listSkills());
  assert.ok(skills.some((s) => s.slug === 'invoice-report-workflow'), 'listSkills returns the new skill');

  // Dismiss hides the card for that task.
  await startNewMockTaskSteady(page, { log });
  await sendAndWait(page, 'S22D_SKILL_PREP_B second workflow to dismiss', 'S22D_SKILL_PREP_B_DONE', 60000);
  await page.locator('[data-testid="skill-suggestion-card"]').waitFor({ state: 'visible', timeout: 12000 });
  await page.locator('[data-testid="skill-suggestion-dismiss"]').click();
  await poll(async () => (await page.locator('[data-testid="skill-suggestion-card"]').count()) === 0, {
    timeoutMs: 5000,
    label: 'card hidden after Dismiss',
  });
  const dismissed = await page.evaluate(() => JSON.parse(localStorage.getItem('skein.skillEvolution.dismissed') || '[]'));
  assert.ok(Array.isArray(dismissed) && dismissed.length >= 2, 'dismissed fingerprints persisted in localStorage');

  // Never turns the setting off and hides the card.
  await startNewMockTaskSteady(page, { log });
  await sendAndWait(page, 'S22D_SKILL_PREP_C third workflow for never', 'S22D_SKILL_PREP_C_DONE', 60000);
  await page.locator('[data-testid="skill-suggestion-card"]').waitFor({ state: 'visible', timeout: 12000 });
  await page.locator('[data-testid="skill-suggestion-never"]').click();
  await poll(async () => (await page.evaluate(() => window.qoder.settings.get())).taskRuntime.skillEvolutionSuggestions === false, {
    timeoutMs: 6000,
    label: 'Never turns taskRuntime.skillEvolutionSuggestions off',
  });
  await poll(async () => (await page.locator('[data-testid="skill-suggestion-card"]').count()) === 0, {
    timeoutMs: 4000,
    label: 'card hidden after Never',
  });
  // Settings → Task runtime shows the toggle off; turn it back on through the real toggle.
  await openSettingsNav(page, 'taskRuntime');
  const toggle = page.locator('[data-testid="taskRuntime-skillEvolutionSuggestions"]');
  await toggle.waitFor({ state: 'visible', timeout: 6000 });
  assert.equal(await toggle.getAttribute('data-checked'), 'false');
  await toggle.scrollIntoViewIfNeeded();
  await toggle.click();
  await poll(async () => (await page.evaluate(() => window.qoder.settings.get())).taskRuntime.skillEvolutionSuggestions === true, {
    timeoutMs: 6000,
    label: 'toggle turns suggestions back on',
  });

  log('Scenario K PASS');
}

// ---------------------------------------------------------------------------
// Block M: Artifact "+" (manual file added to task artifacts, no agent)
// ---------------------------------------------------------------------------
async function ensureArtifactsSection(page) {
  const section = page.locator('[data-testid="right-dock-artifacts"]');
  if (await section.isVisible().catch(() => false)) return;
  const drawerBtn = page.locator('[data-testid="right-dock-drawer-btn"]');
  if ((await drawerBtn.count()) > 0 && (await drawerBtn.first().isVisible())) {
    await drawerBtn.first().click();
    await sleep(200);
    if (await section.isVisible().catch(() => false)) return;
  }
  const toggle = page.locator('button[title="Toggle right panel"]').first();
  if (await toggle.isVisible().catch(() => false)) {
    await toggle.click();
    await sleep(250);
  }
  await section.waitFor({ state: 'visible', timeout: 6000 });
}

async function scenarioMArtifactPlus(ctx) {
  const { mainPage: page, electronApp, manualArtifactPath } = ctx;
  log('Scenario M: manual Artifact "+" (file dialog, artifact chip in RightDock, preview Open + Show in folder, duplicate guard)');

  await electronApp.evaluate(({ dialog, shell }) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [globalThis.__s22dDialog || ''] });
    globalThis.__s22dRevealed = [];
    shell.showItemInFolder = (p) => {
      globalThis.__s22dRevealed.push(p);
    };
  });
  await electronApp.evaluate((_e, target) => {
    globalThis.__s22dDialog = target;
  }, manualArtifactPath);

  // Open the prepared task chat.
  await page.locator('.left-rail [data-testid="left-rail-new-task"]').click();
  await page.locator('[data-testid="new-task-drop-zone"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid^="sidebar-task-"]').first().click();
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 8000 });
  await ensureArtifactsSection(page);
  const addBtn = page.locator('[data-testid="artifact-add-btn"]');
  await addBtn.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal((await page.locator('[data-testid="right-dock-artifact-item"]').count()), 0, 'no artifacts before adding');

  await addBtn.click();
  const item = page.locator('[data-testid="right-dock-artifact-item"]', { hasText: 'manual-artifact.md' });
  await item.waitFor({ state: 'visible', timeout: 8000 });
  assert.equal(await item.getAttribute('data-artifact-path'), manualArtifactPath);
  // No agent turn was triggered.
  assert.ok(!(await page.locator('main').innerText()).includes('S22D_MOCK_OK'), 'adding an artifact must not call the model');

  // Duplicate add is ignored (no second chip, info toast).
  await addBtn.click();
  await sleep(400);
  assert.equal((await page.locator('[data-testid="right-dock-artifact-item"]', { hasText: 'manual-artifact.md' }).count()), 1, 'same file is not added twice');

  // Open via chip click → Preview panel.
  await item.click();
  await page.locator('[data-testid="preview-panel"]').waitFor({ state: 'visible', timeout: 6000 });
  await poll(async () => (await page.locator('[data-testid="preview-panel"]').innerText().catch(() => '')).includes('Added by the user'), {
    timeoutMs: 6000,
    label: 'manual artifact opens in Preview',
  });
  await page.locator('[data-testid="preview-close"]').click();
  await poll(async () => (await page.locator('[data-testid="preview-panel"]').count()) === 0, { timeoutMs: 4000, label: 'preview closed' });
  await ensureArtifactsSection(page);

  // Show in folder via the row "…" menu (shell.showItemInFolder stubbed in main).
  const rowWrap = page.locator('[data-testid="right-dock-artifacts"] .file-row-wrap', { hasText: 'manual-artifact.md' });
  await rowWrap.locator('[data-testid="file-more"]').click();
  await page.locator('[data-testid="file-menu-reveal"]').waitFor({ state: 'visible', timeout: 4000 });
  ctx.shots.push(await shot(page, 'S22-13-artifact-plus.png'));
  await page.locator('[data-testid="file-menu-reveal"]').click();
  await poll(async () => {
    const revealed = await electronApp.evaluate(() => globalThis.__s22dRevealed || []);
    return revealed.some((p) => String(p).toLowerCase() === manualArtifactPath.toLowerCase());
  }, { timeoutMs: 5000, label: 'Show in folder reveals the added artifact' });

  // Direct IPC validation: a missing path and a directory are rejected with a clear error.
  const missing = await page.evaluate((p) => window.qoder.artifacts.add('', p), path.join(TMP_ROOT, 'does-not-exist.txt'));
  assert.equal(missing.ok, false);
  assert.match(String(missing.error), /does not exist/i);
  const dir = await page.evaluate((p) => window.qoder.artifacts.add('', p), TMP_ROOT);
  assert.equal(dir.ok, false);
  assert.match(String(dir.error), /Only existing files/i);

  log('Scenario M PASS');
}

// ---------------------------------------------------------------------------
// Block M2: Repo Wiki + Knowledge Cards (local)
// ---------------------------------------------------------------------------
async function scenarioM2RepoWiki(ctx) {
  const { mainPage: page, electronApp, wikiFixtures } = ctx;
  log('Scenario M2: Repo Wiki + Knowledge Cards (overview/statuses, generate/pause/resume/cancel, store, wiki viewer tree/TOC/reader, cards/tag/detail, search, pin, auto-update, agent sources)');

  // Add both mock workspaces (one to generate, one that stays not generated).
  await page.evaluate(
    async ({ repoDir, emptyDir }) => {
      await window.__skeinTest.addWorkspace({ name: 'mock-repo', path: repoDir, icon: 'FolderKanban', color: '#73CD94', indexed: true });
      await window.__skeinTest.addWorkspace({ name: 'not-generated-repo', path: emptyDir, icon: 'FolderKanban', color: '#E6CE6A', indexed: true });
    },
    { repoDir: wikiFixtures.repoDir, emptyDir: wikiFixtures.emptyDir },
  );

  await page.locator('[data-testid="left-rail-repo-wiki"]').click();
  await page.locator('[data-testid="repo-wiki-view"]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-testid="wiki-overview"]').waitFor({ state: 'visible', timeout: 8000 });

  const mockCard = page.locator('[data-testid^="wiki-repo-card-"]', { hasText: 'mock-repo' }).first();
  await mockCard.waitFor({ state: 'visible', timeout: 8000 });
  const slug = String(await mockCard.getAttribute('data-testid')).replace('wiki-repo-card-', '');
  assert.match(slug, /^mock-repo-[0-9a-f]{6}$/);
  assert.equal(await mockCard.getAttribute('data-status'), 'not_generated');
  assert.match(await page.locator(`[data-testid="wiki-repo-status-${slug}"]`).innerText(), /Not generated/i);
  const emptyCard = page.locator('[data-testid^="wiki-repo-card-"]', { hasText: 'not-generated-repo' }).first();
  await emptyCard.waitFor({ state: 'visible', timeout: 5000 });

  // Filters + project search + pin repo.
  await page.locator('[data-testid="wiki-filter-generated"]').click();
  await poll(async () => (await mockCard.count()) === 0, { timeoutMs: 3000, label: 'Generated filter hides not-generated repo' });
  await page.locator('[data-testid="wiki-filter-not_generated"]').click();
  await mockCard.waitFor({ state: 'visible', timeout: 3000 });
  await page.locator('[data-testid="wiki-filter-all"]').click();
  await page.locator('[data-testid="wiki-project-search"]').fill('zzz-no-such-project');
  await poll(async () => (await page.locator('[data-testid^="wiki-repo-card-"]').count()) === 0, { timeoutMs: 3000, label: 'project search filters cards' });
  await page.locator('[data-testid="wiki-project-search"]').fill('mock-repo');
  await mockCard.waitFor({ state: 'visible', timeout: 3000 });
  await page.locator('[data-testid="wiki-project-search"]').fill('');
  await page.locator(`[data-testid="wiki-pin-repo-${slug}"]`).click();
  await page.locator(`[data-testid="wiki-pinned-repo-${slug}"]`).waitFor({ state: 'visible', timeout: 4000 });
  await page.locator(`[data-testid="wiki-pin-repo-${slug}"]`).click();
  await poll(async () => (await page.locator(`[data-testid="wiki-pinned-repo-${slug}"]`).count()) === 0, { timeoutMs: 4000, label: 'unpin repo removes sidebar pin' });

  // Open repository → overview tab, not generated state + generation panel.
  await page.locator(`[data-testid="wiki-go-generate-${slug}"]`).click();
  await page.locator('[data-testid="wiki-tab-panel-overview"]').waitFor({ state: 'visible', timeout: 6000 });
  await page.locator('[data-testid="wiki-not-generated"]').waitFor({ state: 'visible', timeout: 4000 });
  assert.equal(await page.locator('[data-testid="wiki-repo-view"], [data-testid="repo-wiki-view"]').first().getAttribute('data-screen'), 'repo');
  await page.locator('[data-testid="wiki-generation-panel"]').waitFor({ state: 'visible', timeout: 4000 });
  await page.locator('[data-testid="wiki-language-select"]').waitFor({ state: 'visible', timeout: 3000 });
  await page.locator('[data-testid="wiki-model-select"]').waitFor({ state: 'visible', timeout: 3000 });
  const repoFilesBefore = fs
    .readdirSync(wikiFixtures.repoDir, { recursive: true })
    .map(String)
    .filter((p) => !p.startsWith('.git') && p !== '.git')
    .sort();

  // Generate → wait until the cards phase → Pause → screenshot cards + generation → Resume → done.
  await page.locator('[data-testid="wiki-generate-btn"]').click();
  await poll(async () => (await page.evaluate(() => window.qoder.repoWiki.state())).generation?.state === 'generating', {
    timeoutMs: 5000,
    intervalMs: 30,
    label: 'generation started',
  });
  await poll(
    async () => {
      const st = await page.evaluate(() => window.qoder.repoWiki.state());
      const g = st.generation;
      return g && (g.phase === 'cards' || g.state === 'done') ? g.phase : null;
    },
    { timeoutMs: 12000, intervalMs: 25, label: 'generation reaches cards phase' },
  );
  // Pause (if the fast mock finished before pause, start a regenerate and catch the next run).
  let paused = false;
  for (let attempt = 0; attempt < 2 && !paused; attempt += 1) {
    const cur = (await page.evaluate(() => window.qoder.repoWiki.state())).generation;
    if (!cur || cur.state === 'done' || cur.state === 'cancelled' || cur.state === 'error') {
      if (await page.locator('[data-testid="wiki-tab-overview"]').getAttribute('aria-selected') !== 'true') {
        await page.locator('[data-testid="wiki-tab-overview"]').click();
      }
      await page.locator('[data-testid="wiki-generate-btn"]').click();
      await poll(async () => {
        const g = (await page.evaluate(() => window.qoder.repoWiki.state())).generation;
        return g && g.state === 'generating' && (g.phase === 'pages' || g.phase === 'cards' || g.phase === 'summary' || g.phase === 'analyzing');
      }, { timeoutMs: 5000, intervalMs: 20, label: 'regeneration started' });
      await poll(async () => {
        const g = (await page.evaluate(() => window.qoder.repoWiki.state())).generation;
        return g && g.phase === 'cards' && g.state === 'generating' ? true : null;
      }, { timeoutMs: 12000, intervalMs: 20, label: 'cards phase for pause' });
    }
    if (await page.locator('[data-testid="wiki-pause"]').count() === 0) {
      await page.locator('[data-testid="wiki-tab-overview"]').click();
    }
    await page.locator('[data-testid="wiki-pause"]').click({ timeout: 2000 }).catch(() => undefined);
    try {
      await poll(async () => (await page.evaluate(() => window.qoder.repoWiki.state())).generation?.state === 'paused', {
        timeoutMs: 2500,
        intervalMs: 25,
        label: 'generation paused',
      });
      paused = true;
    } catch {
      paused = false;
    }
  }
  assert.ok(paused, 'generation can be paused in the cards phase');
  const pausedState = (await page.evaluate(() => window.qoder.repoWiki.state())).generation;
  assert.equal(pausedState?.state, 'paused');
  await page.locator('[data-testid="wiki-tab-cards"]').click();
  await page.locator('[data-testid="wiki-generation-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('[data-testid="wiki-generation-panel"]').getAttribute('data-state'), 'paused');
  await page.locator('[data-testid="wiki-cards-empty"]').waitFor({ state: 'visible', timeout: 4000 });
  ctx.shots.push(await shot(page, 'S22-17-cards-generation.png'));
  await page.locator('[data-testid="wiki-resume"]').click();
  await poll(async () => (await page.evaluate(() => window.qoder.repoWiki.state())).generation?.state === 'done', {
    timeoutMs: 15000,
    intervalMs: 40,
    label: 'generation done after resume',
  });
  const genDone = (await page.evaluate(() => window.qoder.repoWiki.state())).generation;
  assert.equal(genDone?.modelUsed, true, 'BYOK model summary was used');
  assert.equal(genDone?.state, 'done');

  // Local store outside the repo: meta/pages/cards/history; no secrets; repo untouched.
  const wikiDir = path.join(GOOSE_ROOT, 'data', 'repoWiki', slug);
  await poll(() => fs.existsSync(path.join(wikiDir, 'meta.json')) && fs.existsSync(path.join(wikiDir, 'cards.json')), {
    timeoutMs: 5000,
    label: 'repoWiki store files written',
  });
  const meta = JSON.parse(fs.readFileSync(path.join(wikiDir, 'meta.json'), 'utf8'));
  assert.equal(meta.name, 'mock-repo');
  assert.match(meta.lastCommit, /^[0-9a-f]{40}$/);
  assert.ok(meta.pagesCount >= 5 && meta.cardsCount >= 4, `expected pages/cards counts, got ${meta.pagesCount}/${meta.cardsCount}`);
  assert.equal(meta.versions.length, 1);
  assert.equal(meta.language, 'auto');
  assert.equal(meta.resolvedLanguage, 'en');
  const storeText = walkFiles(wikiDir)
    .filter((f) => f.endsWith('.json') || f.endsWith('.md'))
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n');
  assert.ok(storeText.includes('Repo Wiki BYOK summary: a small local mock repository'), 'overview uses the BYOK model summary');
  assert.ok(!storeText.includes('s22d_fake_secret_value'), 'secret .env content must not be indexed');
  assert.ok(!storeText.includes('S22D_IGNORED_TOKEN_SHOULD_NOT_BE_INDEXED'), 'gitignored file must not be indexed');
  assert.ok(!storeText.includes('ignored.txt\n') || !storeText.includes('S22D_IGNORED'), 'ignored file absent');
  assert.ok(fs.existsSync(path.join(wikiDir, 'pages', 'overview.md')));
  assert.ok(fs.existsSync(path.join(wikiDir, 'pages', 'module-src.md')));
  assert.ok(fs.existsSync(path.join(wikiDir, 'pages.json')));
  assert.ok(fs.existsSync(path.join(wikiDir, 'history.json')));
  const repoFilesAfter = fs
    .readdirSync(wikiFixtures.repoDir, { recursive: true })
    .map(String)
    .filter((p) => !p.startsWith('.git') && p !== '.git')
    .sort();
  assert.deepEqual(repoFilesAfter, repoFilesBefore, 'generation must not write into the repository');

  // Knowledge Cards tab: list, search, tag filter, detail, pin, regenerate, delete.
  await page.locator('[data-testid="wiki-tab-overview"]').click().catch(() => undefined);
  await page.locator('[data-testid="wiki-tab-cards"]').click();
  await poll(async () => (await page.locator('[data-testid^="wiki-card-item-"]').count()) >= 4, {
    timeoutMs: 8000,
    label: 'cards list populated after generation',
  });
  await page.locator('[data-testid="wiki-card-item-card-src"]').click();
  await page.locator('[data-testid="wiki-card-detail"][data-card-id="card-src"]').waitFor({ state: 'visible', timeout: 5000 });
  const detailText = await page.locator('[data-testid="wiki-card-detail"]').innerText();
  assert.match(detailText, /Module: src/);
  assert.match(detailText, /calculateInvoiceTotal/);
  assert.match(detailText, /src\/core\/billing\.ts/);
  await page.locator('[data-testid="wiki-card-search"]').fill('billing');
  await poll(async () => (await page.locator('[data-testid="wiki-card-item-card-src"]').count()) === 1, { timeoutMs: 3000, label: 'card search matches billing' });
  assert.equal(await page.locator('[data-testid="wiki-card-item-card-dependencies"]').count(), 0, 'card search filters others out');
  await page.locator('[data-testid="wiki-card-search"]').fill('');
  await page.locator('[data-testid="wiki-tag-src"]').click();
  await poll(async () => (await page.locator('[data-testid="wiki-card-item-card-dependencies"]').count()) === 0, { timeoutMs: 3000, label: 'tag filter narrows cards' });
  assert.equal(await page.locator('[data-testid="wiki-card-item-card-src"]').count(), 1);
  await page.locator('[data-testid="wiki-tag-src"]').click();
  await poll(async () => (await page.locator('[data-testid="wiki-card-item-card-dependencies"]').count()) === 1, { timeoutMs: 3000, label: 'tag filter cleared' });
  await page.locator('[data-testid="wiki-card-item-card-src"]').click();
  await page.locator('[data-testid="wiki-card-detail"][data-card-id="card-src"]').waitFor({ state: 'visible', timeout: 4000 });
  ctx.shots.push(await shot(page, 'S22-19-knowledge-cards.png'));

  await page.locator('[data-testid="wiki-card-pin-card-src"]').click();
  await poll(async () => (await page.locator('[data-testid="wiki-card-item-card-src"]').getAttribute('data-pinned')) === 'true', {
    timeoutMs: 4000,
    label: 'card pinned',
  });
  await page.locator('[data-testid="wiki-pinned-card-card-src"]').waitFor({ state: 'visible', timeout: 4000 });
  await page.locator('[data-testid="wiki-card-regenerate"]').click();
  await poll(async () => (await page.locator('[data-testid="wiki-card-version"]').innerText().catch(() => '')) === 'v2', {
    timeoutMs: 6000,
    label: 'regenerated card bumps version to v2',
  });
  assert.equal(await page.locator('[data-testid="wiki-card-item-card-src"]').getAttribute('data-pinned'), 'true', 'pin survives regenerate');
  await page.locator('[data-testid="wiki-card-item-card-dependencies"]').click();
  await page.locator('[data-testid="wiki-card-detail"][data-card-id="card-dependencies"]').waitFor({ state: 'visible', timeout: 4000 });
  await page.locator('[data-testid="wiki-card-delete"]').click();
  await poll(async () => (await page.locator('[data-testid="wiki-card-item-card-dependencies"]').count()) === 0, {
    timeoutMs: 5000,
    label: 'deleted card disappears',
  });

  // Wiki viewer: tree, three columns at 1440, reader/code, copy/export, TOC, pin page, diff versions.
  // The VM display is 150% scaled (CSS viewport ~1152 px), so zoom out to exercise the >=1400 px three-column layout.
  await setZoom(page, electronApp, 0.75);
  const wideWidth = await page.evaluate(() => window.innerWidth);
  assert.ok(wideWidth >= 1400, `wide viewport should be >= 1400 CSS px, got ${wideWidth}`);
  await page.locator('[data-testid="wiki-tab-wiki"]').click();
  await page.locator('[data-testid="wiki-tree"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="wiki-toc"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="wiki-page-title"]').waitFor({ state: 'visible', timeout: 5000 });
  assert.match(await page.locator('[data-testid="wiki-page-title"]').innerText(), /Repo Wiki Overview/);
  assert.ok((await page.locator('[data-testid^="wiki-page-item-"]').count()) >= 5, 'wiki tree lists pages');
  ctx.shots.push(await shot(page, 'S22-16-wiki.png'));

  await page.locator('[data-testid="wiki-page-search"]').fill('Module');
  await poll(async () => (await page.locator('[data-testid^="wiki-page-item-"]').count()) < 5, { timeoutMs: 3000, label: 'page tree search filters' });
  await page.locator('[data-testid="wiki-page-search"]').fill('');
  await page.locator('[data-testid="wiki-tree-toggle-architecture"]').click();
  await poll(async () => (await page.locator('[data-testid="wiki-page-item-module-src"]').count()) === 0, {
    timeoutMs: 3000,
    label: 'collapse hides child pages',
  });
  await page.locator('[data-testid="wiki-tree-toggle-architecture"]').click();
  await page.locator('[data-testid="wiki-page-item-module-src"]').click();
  await poll(async () => (await page.locator('[data-testid="wiki-page-title"]').innerText()).includes('Module: src'), {
    timeoutMs: 5000,
    label: 'module-src page opens',
  });
  await page.locator('[data-testid="wiki-mode-code"]').click();
  await page.locator('[data-testid="wiki-code-view"]').waitFor({ state: 'visible', timeout: 3000 });
  assert.match(await page.locator('[data-testid="wiki-code-view"]').innerText(), /calculateInvoiceTotal/);
  await page.locator('[data-testid="wiki-mode-reader"]').click();
  await page.locator('[data-testid="wiki-doc-body"]').waitFor({ state: 'visible', timeout: 3000 });
  await page.locator('[data-testid="wiki-copy"]').click();
  await page.locator('[data-testid="wiki-export"]').click();
  const exportedFile = path.join(GOOSE_ROOT, 'data', 'repoWiki', 'exports', `${slug}-module-src.md`);
  await poll(() => fs.existsSync(exportedFile), { timeoutMs: 5000, label: 'exported markdown saved' });
  assert.match(fs.readFileSync(exportedFile, 'utf8'), /calculateInvoiceTotal/);

  const tocItems = page.locator('[data-testid^="wiki-toc-item-"]');
  const tocCount = await tocItems.count();
  assert.ok(tocCount >= 2, `expected TOC entries, got ${tocCount}`);
  const lastToc = tocItems.nth(tocCount - 1);
  const lastTocText = (await lastToc.innerText()).trim();
  await lastToc.click();
  await poll(async () => (await lastToc.getAttribute('data-active')) === 'true', { timeoutMs: 3000, label: 'TOC item becomes active' });
  assert.ok(lastTocText.length > 0);
  ctx.shots.push(await shot(page, 'S22-18-wiki-page-viewer.png'));
  await page.locator('[data-testid="wiki-pin-page"]').click();
  await page.locator('[data-testid="wiki-pinned-page-module-src"]').waitFor({ state: 'visible', timeout: 4000 });

  // Narrow layout (<1400 px): tree and TOC collapse into drawers without overlap.
  await setZoom(page, electronApp, 1);
  await setWindowSize(electronApp, 1180, 780);
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await page.locator('[data-testid="wiki-tree-toggle"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="wiki-tree-toggle"]').click();
  await page.locator('[data-testid="wiki-tree-drawer"]').waitFor({ state: 'visible', timeout: 3000 });
  await page.locator('[data-testid="wiki-drawer-close"]').first().click();
  await page.locator('[data-testid="wiki-tree-drawer"]').waitFor({ state: 'hidden', timeout: 3000 });
  await page.locator('[data-testid="wiki-toc-toggle"]').click();
  await page.locator('[data-testid="wiki-toc-drawer"]').waitFor({ state: 'visible', timeout: 3000 });
  await page.locator('[data-testid="wiki-toc-drawer"] .rw-drawer-close').click();
  await page.locator('[data-testid="wiki-toc-drawer"]').waitFor({ state: 'hidden', timeout: 3000 });
  await setWindowSize(electronApp, 1440, 860);
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await sleep(250);

  // Overview: auto-update opt-in + commit → incremental update, version history + diff.
  await page.locator('[data-testid="wiki-tab-overview"]').click();
  await page.locator('[data-testid="wiki-overview-settings"]').waitFor({ state: 'visible', timeout: 4000 });
  await page.locator('[data-testid="wiki-auto-update-toggle"]').click();
  await poll(async () => {
    const st = await page.evaluate(() => window.qoder.repoWiki.state());
    return st.repos.find((r) => r.slug === slug)?.autoUpdate === true;
  }, { timeoutMs: 5000, label: 'auto-update enabled for repo' });
  assert.equal(await page.locator('[data-testid="wiki-sources-toggle"]').getAttribute('data-checked'), 'true', 'cards-as-sources toggle is on');
  await page.locator('[data-testid="wiki-history-v1"]').waitFor({ state: 'visible', timeout: 4000 });

  fs.writeFileSync(
    path.join(wikiFixtures.repoDir, 'src', 'core', 'billing.ts'),
    'export function calculateInvoiceTotal(items: number[]) { return items.reduce((a, b) => a + b, 0) * 1.2; }\nexport const VAT_RATE = 0.2;\nexport interface Invoice { id: string; total: number }\n',
  );
  execFileSync('git', ['-C', wikiFixtures.repoDir, 'add', 'src/core/billing.ts'], { stdio: 'ignore', windowsHide: true });
  execFileSync('git', ['-C', wikiFixtures.repoDir, 'commit', '-m', 'feat: add vat rate'], { stdio: 'ignore', windowsHide: true });
  const autoResults = await page.evaluate(() => window.qoder.repoWiki.checkAutoUpdates());
  assert.deepEqual(autoResults, [{ slug, updated: true }]);
  await poll(async () => (await page.evaluate(() => window.qoder.repoWiki.state())).generation?.state === 'done', {
    timeoutMs: 12000,
    intervalMs: 40,
    label: 'incremental auto-update done',
  });
  await poll(async () => (await page.locator('[data-testid="wiki-history-v2"]').count()) > 0, {
    timeoutMs: 6000,
    label: 'version history shows v2',
  });
  const meta2 = JSON.parse(fs.readFileSync(path.join(wikiDir, 'meta.json'), 'utf8'));
  assert.equal(meta2.versions.length, 2);
  assert.equal(meta2.versions[1].mode, 'incremental');
  assert.ok(meta2.versions[1].changedFiles.includes('src/core/billing.ts'));
  await page.locator('[data-testid="wiki-tab-wiki"]').click();
  await page.locator('[data-testid="wiki-page-item-module-src"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="wiki-page-item-module-src"]').click();
  await poll(async () => (await page.locator('[data-testid="wiki-page-version"]').innerText().catch(() => '')) === 'v2', {
    timeoutMs: 6000,
    label: 'module-src page version v2 after incremental update',
  });
  await page.locator('[data-testid="wiki-diff"]').waitFor({ state: 'visible', timeout: 4000 });
  assert.match(await page.locator('[data-testid="wiki-diff"]').innerText(), /VAT_RATE/);

  // Overview home: generated + not-generated cards, capture S22-15.
  await page.locator('[data-testid="wiki-home"]').click();
  await page.locator('[data-testid="wiki-overview"]').waitFor({ state: 'visible', timeout: 5000 });
  const doneCard = page.locator(`[data-testid="wiki-repo-card-${slug}"]`);
  await doneCard.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await doneCard.getAttribute('data-status'), 'generated');
  assert.match(await page.locator(`[data-testid="wiki-repo-status-${slug}"]`).innerText(), /Generated/i);
  assert.equal(await emptyCard.getAttribute('data-status'), 'not_generated');
  ctx.shots.push(await shot(page, 'S22-15-overview.png'));

  // Agent integration: cards mixed in as cited sources; wiki_search MCP and skein-wiki skill exist; toggle off stops it.
  const skills = await page.evaluate(() => window.qoder.knowledge.listSkills());
  assert.ok(skills.some((s) => s.slug === 'skein-wiki'), 'starter skill skein-wiki is seeded');
  assert.ok(ctx.mock.stats.toolNamesSeen.includes('wiki__wiki_search'), `wiki MCP tool is registered for sessions: ${ctx.mock.stats.toolNamesSeen.filter((n) => n.startsWith('wiki')).join(',')}`);
  await page.locator('.left-rail [data-testid="left-rail-new-task"]').click();
  await page.locator('[data-testid="new-task-drop-zone"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid^="sidebar-task-"]').first().click();
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 8000 });
  await sendAndWait(page, 'S22D_WIKI_ON_TEST how does billing work in src?', 'S22D_WIKI_ON_RESULT mock-repo / Module: src', 60000);

  // Turn the sources toggle off through the Repo Wiki UI, then a new prompt gets no injected card.
  await page.locator('[data-testid="left-rail-repo-wiki"]').click();
  await page.locator(`[data-testid="wiki-repo-card-${slug}"]`).click();
  await page.locator('[data-testid="wiki-tab-overview"]').click();
  const sourcesToggle = page.locator('[data-testid="wiki-sources-toggle"]');
  await sourcesToggle.waitFor({ state: 'visible', timeout: 5000 });
  await sourcesToggle.scrollIntoViewIfNeeded();
  await sourcesToggle.click();
  await poll(async () => (await page.evaluate(() => window.qoder.repoWiki.state())).settings.useCardsAsSources === false, {
    timeoutMs: 5000,
    label: 'sources toggle persisted off',
  });
  await page.locator('.left-rail [data-testid="left-rail-new-task"]').click();
  await page.locator('[data-testid="new-task-drop-zone"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid^="sidebar-task-"]').first().click();
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 8000 });
  await sendAndWait(page, 'S22D_WIKI_OFF_TEST how does billing work in src?', 'S22D_WIKI_OFF_RESULT none', 60000);
  // Turn it back on for later scenarios.
  await page.evaluate(() => window.qoder.repoWiki.setSettings({ useCardsAsSources: true }));

  log('Scenario M2 PASS');
}

async function main() {
  const shortcutHygiene = startShortcutHygiene('S22D-E2E');
  assert.ok(fs.existsSync(GOOSE_BINARY), `goose.exe not found at ${GOOSE_BINARY}`);
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.mkdirSync(GOOSE_ROOT, { recursive: true });
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });

  const userGooseBefore = snapshotUserGooseDirs();
  const userAgentsDir = path.join(os.homedir(), '.agents');
  const userAgentsBefore = snapshotDir(userAgentsDir);
  const qoderVibeBefore = fs.existsSync(QODER_VIBE_APP_DIR) ? execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' }) : '';

  const defaultCwd = path.join(GOOSE_ROOT, 'default-cwd');
  fs.mkdirSync(defaultCwd, { recursive: true });
  fs.writeFileSync(path.join(defaultCwd, 'README.md'), '# S22d Workspace\n');

  const fixturesRoot = path.join(TMP_ROOT, 'fixtures');
  fs.mkdirSync(fixturesRoot, { recursive: true });
  const petFixtures = await createPetdexFixtures(fixturesRoot);
  const manualArtifactPath = path.join(fixturesRoot, 'manual-artifact.md');
  fs.writeFileSync(manualArtifactPath, '# Manual artifact\n\nAdded by the user with the Artifacts "+" button.\n');
  const wikiFixtures = createWikiMockRepo(fixturesRoot);
  const mockState = {};
  const mock = await startMockOpenAiServer(buildMockHandlers(mockState));
  const ctx = { mock, mockState, defaultCwd, petFixtures, manualArtifactPath, wikiFixtures, shots: [] };
  const allErrors = [];

  try {
    log('Launching Skein Electron app...');
    const inst = await launchQoderApp({ QODER_E2E_MOCK_URL: mock.baseUrl });
    let runErr = null;
    try {
      ctx.mainPage = inst.mainPage;
      ctx.electronApp = inst.electronApp;
      await setWindowSize(inst.electronApp, 1440, 860);
      await inst.mainPage.evaluate(() => window.dispatchEvent(new Event('resize')));
      await inst.mainPage.evaluate(() => window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }));
      await sleep(200);
      log('Starting mock task...');
      await startNewMockTaskSteady(inst.mainPage, { log });
      await sendAndWait(inst.mainPage, 'S22D_START task', 'S22D_STARTED', 60000);

      if (want('j')) await scenarioJPetdex(ctx);
      if (want('k')) await scenarioKSkillEvolution(ctx);
      if (want('m')) await scenarioMArtifactPlus(ctx);
      if (want('m2')) await scenarioM2RepoWiki(ctx);

      allErrors.push(...inst.errors);
    } catch (err) {
      runErr = err;
    } finally {
      try {
        await closeAndVerifyCleanExit(inst.electronApp, 'S22d Instance');
      } catch (closeErr) {
        if (!runErr) runErr = closeErr;
      }
    }
    if (runErr) throw runErr;
  } finally {
    mock.server.closeAllConnections?.();
    await new Promise((r) => mock.server.close(() => r()));
  }

  assert.equal(allErrors.length, 0, `Unexpected console/page errors:\n${allErrors.join('\n')}`);
  const leftovers = powershell(
    `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${TMP_ROOT.replace(/'/g, "''")}*' -and $_.Name -ne 'powershell.exe' } | ForEach-Object { $_.Name + ':' + $_.ProcessId }`,
  );
  assert.equal(leftovers, '', `No processes from tmp run dir left: ${leftovers}`);
  for (const f of [path.join(GOOSE_ROOT, 'config', 'config.yaml'), ...walkFiles(USER_DATA_DIR).filter((x) => x.endsWith('.json') && !x.includes('Local Storage'))]) {
    if (fs.existsSync(f)) assert.equal(hasUtf8Bom(f), false, `${path.relative(TMP_ROOT, f)} must NOT have UTF-8 BOM`);
  }
  assert.deepEqual(snapshotUserGooseDirs(), userGooseBefore, 'User Goose directories must remain untouched');
  assert.deepEqual(snapshotDir(userAgentsDir), userAgentsBefore, '~/.agents must remain untouched');
  if (fs.existsSync(QODER_VIBE_APP_DIR)) {
    const after = execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' });
    assert.equal(after, qoderVibeBefore, 'qoder-vibe-app must remain untouched');
  }
  if (!process.env.S22D_KEEP_TMP) fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s22d'), { recursive: true, force: true });
  shortcutHygiene.check();

  log('ALL S22D SCENARIOS (J, K, M, M2) + HYGIENE PASSED (0 errors, clean exit).');
  for (const f of ctx.shots) log('shot:', f);
}

main().catch((err) => {
  console.error('[S22D-E2E] FAILED:', err);
  process.exit(1);
});
