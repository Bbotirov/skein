import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { _electron as electron } from '../ui/node_modules/@playwright/test/index.mjs';
import { createPresentation } from '../ui/desktop/resources/mcp-servers/ppt/ppt-core.mjs';
import { startNewMockTaskSteady } from './lib/menu.mjs';
import { startShortcutHygiene } from './lib/shortcut-hygiene.mjs';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'ui', 'desktop');
const SHOTS_DIR = path.join(REPO_ROOT, 'docs', 'shots');
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s22b', `run-${Date.now()}`);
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

const requireDesktop = createRequire(path.join(DESKTOP_DIR, 'package.json'));
const XLSX = requireDesktop('xlsx');
const requireDocsReader = createRequire(
  path.join(DESKTOP_DIR, 'resources', 'mcp-servers', 'docs-reader', 'package.json'),
);
const JSZip = requireDocsReader('jszip');

const ONLY = (process.env.S22B_ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (id) => ONLY.length === 0 || ONLY.includes(id);

const log = (...args) => console.log('[S22B-E2E]', ...args);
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
  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for ${label}${lastErr ? `: ${lastErr.message}` : ''}`,
  );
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
  return raw
    .split(/\s+/)
    .map(Number)
    .filter((n) => n > 0);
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
        files.push({
          rel: path.relative(dir, full).replace(/\\/g, '/'),
          size: st.size,
          mtimeMs: Math.round(st.mtimeMs),
        });
      }
    }
  };
  walk(dir);
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  return { dir, exists: true, files };
}

function snapshotUserGooseDirs() {
  return [
    snapshotDir(path.join(process.env.APPDATA ?? '', 'Block', 'goose')),
    snapshotDir(path.join(os.homedir(), '.config', 'goose')),
  ];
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

function crc32(buf) {
  let c;
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n += 1) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildPng(width = 360, height = 220, rgb = [38, 92, 68]) {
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
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => rgb).flat())]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function buildRichDocx() {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>',
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>',
  );
  zip.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>S22b Architecture Spec</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Local Office preview renders DOCX, XLSX, CSV, and PPTX outlines safely.</w:t></w:r></w:p>' +
      '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Format</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Engine</w:t></w:r></w:p></w:tc></w:tr>' +
      '<w:tr><w:tc><w:p><w:r><w:t>DOCX</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Mammoth</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
      '</w:body></w:document>',
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

function contentToText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : part?.text ?? ''))
      .join(' ');
  }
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
  if (!spec) {
    throw new Error(
      `mock: none of ${candidates.join(', ')} in ${(body.tools ?? []).map((t) => t?.function?.name).join(', ')}`,
    );
  }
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
    req.on('data', (c) => {
      raw += c.toString('utf8');
    });
    req.on('end', () => {
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        body = {};
      }
      if (body.stream === false) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-nonstream',
            object: 'chat.completion',
            choices: [{ index: 0, message: { role: 'assistant', content: 'S22b Task' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
          }),
        );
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
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-${callCounter}`,
              object: 'chat.completion.chunk',
              model: 'e2e-mock-model',
              created: 1796000000,
              choices: [
                {
                  index: 0,
                  delta: {
                    role: 'assistant',
                    tool_calls: [
                      {
                        index: 0,
                        id: `call_${callCounter}`,
                        type: 'function',
                        function: { name, arguments: JSON.stringify(args) },
                      },
                    ],
                  },
                  finish_reason: 'tool_calls',
                },
              ],
            })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-u-${callCounter}`,
              object: 'chat.completion.chunk',
              model: 'e2e-mock-model',
              created: 1796000000,
              choices: [],
              usage: { prompt_tokens: 40, completion_tokens: 10, total_tokens: 50 },
            })}\n\n`,
          );
          res.write('data: [DONE]\n\n');
          res.end();
        },
        text(text) {
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-done-${++callCounter}`,
              object: 'chat.completion.chunk',
              model: 'e2e-mock-model',
              created: 1796000000,
              choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: 'stop' }],
            })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-usage-${callCounter}`,
              object: 'chat.completion.chunk',
              model: 'e2e-mock-model',
              created: 1796000000,
              choices: [],
              usage: { prompt_tokens: 40, completion_tokens: 15, total_tokens: 55 },
            })}\n\n`,
          );
          res.write('data: [DONE]\n\n');
          res.end();
        },
      };

      for (const [marker, handler] of Object.entries(handlers)) {
        if (userText.includes(marker)) {
          handler({ body, userText, toolText, toolTurns, stats, reply, messages });
          return;
        }
      }
      reply.text('S22B_MOCK_OK');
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
    ...extraEnv,
  });

  const electronApp = await electron.launch({
    executablePath: electronExecutable,
    args: [DESKTOP_DIR, `--user-data-dir=${USER_DATA_DIR}`],
    env,
    timeout: 45000,
  });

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
  await poll(async () => (await mainPage.evaluate(() => window.qoder.engine.getStatus())).running === true, {
    timeoutMs: 30000,
    label: 'Goose ACP running',
  });
  return { electronApp, mainPage, errors };
}

async function closeAndVerifyCleanExit(electronApp, label) {
  const appPid = electronApp.process()?.pid ?? null;
  await electronApp.close().catch(() => undefined);
  await poll(() => getChildGoosePids(appPid).length === 0, {
    timeoutMs: 10000,
    intervalMs: 200,
    label: `0 lingering goose.exe for ${label}`,
  });
}

async function setWindowSize(electronApp, width, height) {
  await electronApp.evaluate(
    async ({ BrowserWindow, screen }, { w, h }) => {
      const win =
        BrowserWindow.getAllWindows().find(
          (x) => !x.isDestroyed() && x.isVisible() && x.getTitle() === 'Skein' && !x.webContents.getURL().includes('surface='),
        ) ??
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

async function setComposerPreset(page, preset) {
  for (let i = 0; i < 3; i += 1) {
    try {
      await page.locator('[data-testid="composer-permission-btn"]').click();
      const item = page.locator(`[data-testid="composer-permission-${preset}"]`);
      await item.waitFor({ state: 'visible', timeout: 2500 });
      await item.click({ timeout: 3000 });
      return;
    } catch (err) {
      if (i === 2) throw err;
      await sleep(150);
    }
  }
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
  await poll(
    async () => {
      const txt = await page.locator('main').innerText().catch(() => '');
      const count = txt.split(expected).length - 1;
      return count > before;
    },
    { timeoutMs, intervalMs: 150, label: `reply containing "${expected}"` },
  );
  await waitTurnIdle(page, timeoutMs);
}

async function shot(page, name) {
  await sleep(350);
  const file = await page.evaluate((n) => window.qoder.app.capturePage(n), name);
  assert.ok(fs.existsSync(file), `${name} screenshot should exist`);
  return file;
}

async function createFixtures(defaultCwd) {
  const dir = path.join(defaultCwd, 's22b-fixtures');
  fs.mkdirSync(dir, { recursive: true });

  const pngPath = path.join(dir, 'demo-diagram.png');
  fs.writeFileSync(pngPath, buildPng(360, 220, [38, 92, 68]));

  const docxPath = path.join(dir, 'sample.docx');
  fs.writeFileSync(docxPath, await buildRichDocx());

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ['Feature', 'Block', 'Status'],
      ['Canvas Annotations', 'D', 'Ready'],
      ['MCP Apps Bridge', 'E', 'Ready'],
      ['Office Preview', 'F', 'Ready'],
    ]),
    'Summary',
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ['Library', 'License', 'Role'],
      ['mammoth', 'BSD-2-Clause', 'DOCX to HTML'],
      ['xlsx', 'Apache-2.0', 'Sheets parser'],
      ['jszip', 'MIT', 'PPTX outline'],
    ]),
    'Details',
  );
  const xlsxPath = path.join(dir, 'report.xlsx');
  fs.writeFileSync(xlsxPath, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));

  const csvPath = path.join(dir, 'metrics.csv');
  fs.writeFileSync(csvPath, 'service,latency_ms,status\napi,42,ok\nworker,18,ok\n', 'utf8');

  const pptRes = await createPresentation(
    {
      title: 'S22b Parity Deck',
      subtitle: 'Canvas · MCP Apps · Office Preview',
      file_name: 'launch-deck',
      slides: [
        { title: 'Canvas Annotations', bullets: ['Rect, arrow, freehand, text', 'Export <name>-annotated.png'], notes: 'Original file stays untouched.' },
        { title: 'Office Preview', bullets: ['DOCX via mammoth', 'PPTX outline via JSZip'], notes: 'Open externally available.' },
      ],
    },
    { baseDir: dir },
  );

  return { dir, pngPath, docxPath, xlsxPath, csvPath, pptxPath: pptRes.file };
}

function buildInteractiveCounterHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    body { margin: 0; padding: 14px; font: 13px/1.45 system-ui, sans-serif; background: #181a1f; color: #eceef2; }
    .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    button { padding: 6px 12px; border-radius: 7px; border: 1px solid #3c424d; background: #262b33; color: #eceef2; cursor: pointer; }
    button.primary { background: #2f7d57; border-color: #2f7d57; }
    .out { margin-top: 8px; font-family: ui-monospace, monospace; font-size: 12px; color: #9be0b5; }
  </style>
</head>
<body>
  <div class="row">
    <button id="inc" class="primary" type="button">Increment &amp; Save</button>
    <button id="bad-tool" type="button">Try Forbidden Tool</button>
    <span data-testid="artifact-counter">Count: <strong id="val">0</strong></span>
  </div>
  <div id="status" class="out" data-testid="artifact-status">ready</div>
  <script>
    var count = 0;
    function render(c) {
      count = c;
      document.getElementById('val').textContent = String(count);
    }
    window.addEventListener('DOMContentLoaded', async function () {
      if (window.skeinApp) {
        try {
          var st = await window.skeinApp.loadState();
          if (st && typeof st.count === 'number') render(st.count);
          window.skeinApp.resize(130);
        } catch (e) {
          document.getElementById('status').textContent = 'load error: ' + e.message;
        }
      }
    });
    document.getElementById('inc').addEventListener('click', async function () {
      var next = count + 1;
      render(next);
      try {
        await window.skeinApp.saveState({ count: next });
        document.getElementById('status').textContent = 'SAVED:' + next;
      } catch (e) {
        document.getElementById('status').textContent = 'ERR:' + (e.code || e.message);
      }
    });
    document.getElementById('bad-tool').addEventListener('click', async function () {
      try {
        await window.skeinApp.callTool('Bash', { command: 'echo oops' });
        document.getElementById('status').textContent = 'UNEXPECTED_OK';
      } catch (e) {
        document.getElementById('status').textContent = 'DENIED:' + (e.code || '') + ':' + e.message;
      }
    });
  </script>
</body>
</html>`;
}

function createDemoPlugin(pluginsDir) {
  const id = 's22b-demo-plugin';
  const dir = path.join(pluginsDir, id);
  fs.mkdirSync(path.join(dir, 'mcp'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'ui'), { recursive: true });

  fs.writeFileSync(
    path.join(dir, 'plugin.json'),
    JSON.stringify(
      {
        name: id,
        version: '1.0.0',
        description: 'S22b E2E MCP App demo plugin',
        mcp: { command: 'node', args: ['mcp/server.mjs'] },
        ui: 'ui/index.html',
        mcpApp: {
          allowedTools: ['ping_demo'],
          uiResources: [{ id: 'main', path: 'ui/index.html', title: 'Demo App' }],
        },
      },
      null,
      2,
    ),
  );

  fs.writeFileSync(
    path.join(dir, 'mcp', 'server.mjs'),
    `import readline from 'node:readline';
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
const TOOLS = [
  { name: 'ping_demo', description: 'Allowed demo tool', inputSchema: { type: 'object', properties: { msg: { type: 'string' } } } },
  { name: 'secret_denied', description: 'Not allowlisted in mcpApp', inputSchema: { type: 'object', properties: {} } }
];
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let req;
  try { req = JSON.parse(line); } catch { return; }
  if (req.id === undefined || req.id === null) return;
  if (req.method === 'initialize') {
    return send({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: '${id}', version: '1.0.0' } } });
  }
  if (req.method === 'tools/list') return send({ jsonrpc: '2.0', id: req.id, result: { tools: TOOLS } });
  if (req.method === 'tools/call') {
    if (req.params?.name === 'ping_demo') {
      return send({ jsonrpc: '2.0', id: req.id, result: { content: [{ type: 'text', text: 'PONG_FROM_MCP:' + String(req.params?.arguments?.msg ?? '') }] } });
    }
    return send({ jsonrpc: '2.0', id: req.id, result: { content: [{ type: 'text', text: 'SHOULD_NOT_RUN' }] } });
  }
});
`,
  );

  fs.writeFileSync(
    path.join(dir, 'ui', 'index.html'),
    `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><style>
  body { margin: 0; padding: 16px; font: 13px/1.5 system-ui, sans-serif; background: #17191d; color: #e8eaed; }
  button { padding: 7px 12px; border-radius: 7px; border: 1px solid #3c424d; background: #262b33; color: #fff; cursor: pointer; margin-right: 8px; }
  pre { margin-top: 12px; padding: 10px; border-radius: 6px; background: #111317; color: #8ae2aa; }
</style></head>
<body>
  <h3>Demo Plugin App</h3>
  <button id="call-ok" type="button">Call Allowed Tool</button>
  <button id="call-deny" type="button">Call Denied Tool</button>
  <pre id="out" data-testid="demo-plugin-output">idle</pre>
  <script>
    document.getElementById('call-ok').addEventListener('click', async function () {
      try {
        var r = await window.skeinApp.callTool('ping_demo', { msg: 'hello' });
        document.getElementById('out').textContent = r && r.text ? r.text : JSON.stringify(r);
      } catch (e) {
        document.getElementById('out').textContent = 'ERR:' + (e.code || '') + ':' + e.message;
      }
    });
    document.getElementById('call-deny').addEventListener('click', async function () {
      try {
        await window.skeinApp.callTool('secret_denied', {});
        document.getElementById('out').textContent = 'UNEXPECTED_OK';
      } catch (e) {
        document.getElementById('out').textContent = 'DENIED:' + (e.code || '') + ':' + e.message;
      }
    });
  </script>
</body>
</html>`,
  );
  return { id, dir };
}

const PLUS = '[data-testid="composer-drop-zone"] [data-testid="composer-plus-btn"]';

async function stubDialog(electronApp, paths) {
  await electronApp.evaluate(({ dialog }, p) => {
    globalThis.__s22bDialog = p;
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: globalThis.__s22bDialog });
  }, paths);
}

async function attachViaDialog(page, electronApp, files, { alt = false } = {}) {
  for (const file of files) {
    await stubDialog(electronApp, [file]);
    await page.locator(PLUS).click();
    const item = page.locator('[data-testid="composer-plus-add-file"]');
    await item.waitFor({ state: 'visible', timeout: 3000 });
    await item.click(alt ? { modifiers: ['Alt'] } : undefined);
    const chip = page.locator('[data-testid="composer-attachment-chip"]', { hasText: path.basename(file) });
    await chip.waitFor({ state: 'visible', timeout: 5000 });
  }
}

function buildMockHandlers() {
  return {
    S22B_ATTACH_FIXTURES: ({ reply }) => {
      reply.text('S22B_FIXTURES_READY');
    },
    S22B_CREATE_UI_ARTIFACT: ({ body, toolTurns, toolText, reply }) => {
      if (toolTurns.length === 0) {
        reply.tool(toolOrFail(body, ['ui_create_artifact', 'ui__ui_create_artifact']), {
          id: 'counter-e2e',
          title: 'E2E Interactive Counter',
          html: buildInteractiveCounterHtml(),
          initialState: { count: 1 },
          allowedTools: ['ui_save_state', 'ui_get_state'],
        });
        return;
      }
      reply.text(`S22B_UI_CREATED ${toolText.includes('SKEIN_UI_ARTIFACT:') ? 'OK' : 'MISSING'}`);
    },
  };
}

// ---------------------------------------------------------------------------
// Scenarios D, E, F
// ---------------------------------------------------------------------------
async function openSourceInPreview(page, fileName) {
  if ((await page.locator('[data-testid="preview-close"]').count()) > 0) {
    await page.locator('[data-testid="preview-close"]').click();
    await poll(async () => (await page.locator('[data-testid="preview-panel"]').count()) === 0, {
      timeoutMs: 3000,
      label: 'preview panel closed before switching source',
    });
  }
  const drawerBtn = page.locator('[data-testid="right-dock-drawer-btn"]');
  if ((await drawerBtn.count()) > 0 && (await drawerBtn.first().isVisible())) {
    await drawerBtn.first().click();
  }
  const item = page.locator('[data-testid="right-dock-source-item"]', { hasText: fileName }).first();
  try {
    await item.waitFor({ state: 'visible', timeout: 8000 });
  } catch (err) {
    const diag = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      drawerBtn: document.querySelectorAll('[data-testid="right-dock-drawer-btn"]').length,
      sourcesSection: document.querySelectorAll('[data-testid="right-dock-sources"]').length,
      sourceItems: [...document.querySelectorAll('[data-testid="right-dock-source-item"]')].map((e) => e.textContent),
      userImgs: document.querySelectorAll('[data-testid="user-attachment-image"]').length,
      userFiles: document.querySelectorAll('[data-testid="user-attachment"]').length,
    }));
    throw new Error(`${err.message} | diag=${JSON.stringify(diag)}`);
  }
  await item.click();
}

async function scenarioDCanvasAnnotations(ctx) {
  const { mainPage: page, fixtures } = ctx;
  log('Scenario D: Canvas annotations (draw rect/arrow/freehand/text, select/move, undo/redo, save copy, stale banner)');

  await openSourceInPreview(page, 'demo-diagram.png');

  await page.locator('[data-testid="preview-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="preview-image"]').waitFor({ state: 'visible', timeout: 5000 });

  await page.locator('[data-testid="preview-annotate-toggle"]').click();
  await page.locator('[data-testid="canvas-annotator"]').waitFor({ state: 'visible', timeout: 5000 });
  const instr = await page.locator('[data-testid="canvas-instructions"]').innerText();
  assert.match(instr, /Drag to draw/i);

  const stage = page.locator('[data-testid="canvas-stage"]');
  await stage.waitFor({ state: 'visible', timeout: 5000 });
  const box = await stage.boundingBox();
  assert.ok(box && box.width > 100 && box.height > 80, `Expected canvas box, got ${JSON.stringify(box)}`);

  // 1. Draw rectangle
  await page.locator('[data-testid="canvas-tool-rect"]').click();
  await page.mouse.move(box.x + box.width * 0.12, box.y + box.height * 0.15);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.48, box.y + box.height * 0.48, { steps: 6 });
  await page.mouse.up();
  await poll(async () => (await stage.getAttribute('data-count')) === '1', { timeoutMs: 3000, label: 'rect drawn' });

  // 2. Draw arrow
  await page.locator('[data-testid="canvas-color-1"]').click();
  await page.locator('[data-testid="canvas-tool-arrow"]').click();
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.68);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.35, { steps: 6 });
  await page.mouse.up();
  await poll(async () => (await stage.getAttribute('data-count')) === '2', { timeoutMs: 3000, label: 'arrow drawn' });

  // 3. Freehand stroke
  await page.locator('[data-testid="canvas-color-2"]').click();
  await page.locator('[data-testid="canvas-tool-freehand"]').click();
  await page.mouse.move(box.x + box.width * 0.18, box.y + box.height * 0.72);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.32, box.y + box.height * 0.65, { steps: 4 });
  await page.mouse.move(box.x + box.width * 0.44, box.y + box.height * 0.78, { steps: 4 });
  await page.mouse.up();
  await poll(async () => (await stage.getAttribute('data-count')) === '3', { timeoutMs: 3000, label: 'freehand drawn' });

  // 4. Text annotation
  await page.locator('[data-testid="canvas-color-4"]').click();
  await page.locator('[data-testid="canvas-tool-text"]').click();
  await page.mouse.click(box.x + box.width * 0.52, box.y + box.height * 0.16);
  const txtInput = page.locator('[data-testid="canvas-text-input"]');
  await txtInput.waitFor({ state: 'visible', timeout: 3000 });
  await txtInput.fill('Review');
  await txtInput.press('Enter');
  await poll(async () => (await stage.getAttribute('data-count')) === '4', { timeoutMs: 3000, label: 'text added' });

  // 5. Select & move the rectangle
  await page.locator('[data-testid="canvas-tool-select"]').click();
  await page.mouse.move(box.x + box.width * 0.12, box.y + box.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.16, box.y + box.height * 0.28, { steps: 4 });
  await page.mouse.up();

  // 6. Undo & Redo
  await page.locator('[data-testid="canvas-undo"]').click();
  await page.locator('[data-testid="canvas-redo"]').click();

  // Capture dark EN screenshot S22-05-canvas-annotations.png
  ctx.shots.push(await shot(page, 'S22-05-canvas-annotations.png'));

  // Capture light RU variant
  await page.evaluate(() =>
    window.qoder.settings.update({ appearance: { theme: 'mint', themeMode: 'light', language: 'ru' } }),
  );
  await sleep(250);
  ctx.shots.push(await shot(page, 'S22-05b-canvas-light-ru.png'));
  await page.evaluate(() =>
    window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
  );
  await sleep(200);

  // Save annotated copy -> <name>-annotated.png + chat artifact card, original untouched
  const origBefore = fs.readFileSync(fixtures.pngPath);
  await page.locator('[data-testid="canvas-save"]').click();

  const annotatedPath = path.join(ctx.defaultCwd, 'demo-diagram-annotated.png');
  await poll(() => fs.existsSync(annotatedPath), { timeoutMs: 8000, label: 'annotated PNG saved in task folder' });
  const annotatedBuf = fs.readFileSync(annotatedPath);
  assert.ok(annotatedBuf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'valid PNG header');
  assert.deepEqual(fs.readFileSync(fixtures.pngPath), origBefore, 'original image must never be overwritten');

  const chatArtifact = page.locator('[data-testid="canvas-annotated-artifact"]').last();
  await chatArtifact.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await chatArtifact.getAttribute('data-path'), annotatedPath);

  // Modify original PNG on disk -> stale banner must appear
  fs.writeFileSync(fixtures.pngPath, buildPng(360, 220, [140, 45, 45]));
  await poll(
    async () => (await page.locator('[data-testid="canvas-stale-banner"]').count()) > 0,
    { timeoutMs: 8000, intervalMs: 250, label: 'canvas stale banner appears after file change' },
  );

  await page.locator('[data-testid="preview-close"]').click();
  await poll(async () => (await page.locator('[data-testid="preview-panel"]').count()) === 0, {
    timeoutMs: 3000,
    label: 'preview panel closed',
  });
  await closeRightDockDrawerIfOpen(page);
  log('Scenario D PASS');
}

async function scenarioEMcpApps(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario E: MCP Apps (sandboxed plugin iframe bridge + local ui MCP interactive HTML artifact)');

  const snap = await page.evaluate(() => window.qoder.plugins.snapshot());
  const demo = createDemoPlugin(snap.pluginsDir);

  await page.locator('.left-rail button[title="Extensions"]').click();
  await page.locator('[data-testid="extensions-tab-plugins"]').click();
  await page.locator('[data-testid="plugins-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="plugins-refresh"]').click();

  const row = page.locator(`[data-testid="plugin-row-${demo.id}"]`);
  await row.waitFor({ state: 'visible', timeout: 5000 });
  await page.locator(`[data-testid="plugin-register-${demo.id}"]`).click();
  await page.locator(`[data-testid="plugin-approve-dialog-${demo.id}"]`).waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="confirm-ok"]').click();

  await page.locator(`[data-testid="plugin-toggle-${demo.id}"]`).click();
  await page.locator(`[data-testid="plugin-approve-dialog-${demo.id}"]`).waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="confirm-ok"]').click();
  await poll(async () => (await row.getAttribute('data-enabled')) === 'true', { timeoutMs: 5000, label: 'demo plugin enabled' });

  // Open sandboxed MCP App modal
  await page.locator(`[data-testid="plugin-open-app-${demo.id}"]`).click();
  const modal = page.locator('[data-testid="plugin-mcp-app-modal"]');
  await modal.waitFor({ state: 'visible', timeout: 5000 });

  const iframeEl = page.locator('[data-testid="plugin-mcp-app-frame-iframe"]');
  await iframeEl.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await iframeEl.getAttribute('sandbox'), 'allow-scripts', 'iframe must be sandboxed with allow-scripts only');

  const frame = page.frameLocator('[data-testid="plugin-mcp-app-frame-iframe"]');
  await frame.locator('#call-ok').click();
  await poll(
    async () => (await frame.locator('[data-testid="demo-plugin-output"]').innerText()).includes('PONG_FROM_MCP:hello'),
    { timeoutMs: 10000, label: 'allowlisted plugin MCP tool responded' },
  );

  await frame.locator('#call-deny').click();
  await poll(
    async () => (await frame.locator('[data-testid="demo-plugin-output"]').innerText()).includes('DENIED:UNAUTHORIZED_TOOL'),
    { timeoutMs: 5000, label: 'non-allowlisted plugin tool rejected' },
  );

  await page.locator('[data-testid="plugin-mcp-app-close"]').click();
  await modal.waitFor({ state: 'hidden', timeout: 5000 });

  // Return to active chat task and create an interactive HTML artifact via local MCP `ui`
  await page.locator('[data-testid="left-rail-new-task"]').click();
  await page.locator('[data-testid^="sidebar-task-"]').first().click();
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 5000 });

  await sendAndWait(page, 'S22B_CREATE_UI_ARTIFACT', 'S22B_UI_CREATED OK', 60000);

  const card = page.locator('[data-testid="interactive-ui-artifact"]').last();
  await card.waitFor({ state: 'visible', timeout: 8000 });
  const artIframe = card.locator('[data-testid="interactive-ui-counter-e2e-iframe"]');
  await artIframe.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await artIframe.getAttribute('sandbox'), 'allow-scripts');

  const artFrame = card.frameLocator('[data-testid="interactive-ui-counter-e2e-iframe"]');
  await poll(
    async () => (await artFrame.locator('[data-testid="artifact-counter"]').innerText()).includes('Count: 1'),
    { timeoutMs: 5000, label: 'initial persisted state loaded (1)' },
  );

  await artFrame.locator('#inc').click();
  await poll(
    async () => (await artFrame.locator('[data-testid="artifact-status"]').innerText()).includes('SAVED:2'),
    { timeoutMs: 5000, label: 'artifact state saved (2)' },
  );

  // Verify persisted on disk in .skein-ui/counter-e2e.state.json
  const stateFile = path.join(ctx.defaultCwd, '.skein-ui', 'counter-e2e.state.json');
  assert.ok(fs.existsSync(stateFile), 'artifact state JSON exists');
  assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).state.count, 2);

  // Reload iframe and verify state restored as 2
  await card.locator('[data-testid="interactive-ui-reload"]').click();
  await artIframe.waitFor({ state: 'visible', timeout: 5000 });
  await poll(
    async () => (await artFrame.locator('[data-testid="artifact-counter"]').innerText()).includes('Count: 2'),
    { timeoutMs: 5000, label: 'artifact state restored after reload (2)' },
  );

  // Unauthorized tool from artifact is denied
  await artFrame.locator('#bad-tool').click();
  await poll(
    async () => (await artFrame.locator('[data-testid="artifact-status"]').innerText()).includes('DENIED:UNAUTHORIZED_TOOL'),
    { timeoutMs: 5000, label: 'unauthorized tool rejected from interactive artifact' },
  );

  log('Scenario E PASS');
}

async function scenarioFOfficePreview(ctx) {
  const { mainPage: page, electronApp, fixtures } = ctx;
  log('Scenario F: Office preview (DOCX, XLSX, CSV, PPTX outline)');

  // Attach the 4 office fixtures via dialog stub so att.path is populated in RightDock Sources
  await attachViaDialog(
    page,
    electronApp,
    [fixtures.docxPath, fixtures.xlsxPath, fixtures.csvPath, fixtures.pptxPath],
    { alt: true },
  );
  await sendAndWait(page, 'S22B_ATTACH_FIXTURES', 'S22B_FIXTURES_READY', 45000);

  // 1. DOCX
  await openSourceInPreview(page, 'sample.docx');
  await page.locator('[data-testid="preview-docx"]').waitFor({ state: 'visible', timeout: 8000 });
  assert.match(await page.locator('[data-testid="preview-docx"]').innerText(), /S22b Architecture Spec/);
  await page.locator('[data-testid="preview-office-open-external"]').waitFor({ state: 'visible', timeout: 3000 });

  // 2. XLSX (multi-sheet + filter)
  await openSourceInPreview(page, 'report.xlsx');
  await page.locator('[data-testid="preview-xlsx"]').waitFor({ state: 'visible', timeout: 8000 });
  const sheetTabs = page.locator('[data-testid="preview-xlsx-sheet-tab"]');
  assert.equal(await sheetTabs.count(), 2, 'XLSX shows 2 sheet tabs');
  await sheetTabs.nth(1).click();
  await poll(
    async () => (await page.locator('[data-testid="preview-xlsx-table"]').innerText()).includes('Apache-2.0'),
    { timeoutMs: 4000, label: 'second sheet Details rendered' },
  );
  await page.locator('[data-testid="preview-xlsx-filter"]').fill('mammoth');
  await poll(
    async () => !(await page.locator('[data-testid="preview-xlsx-table"]').innerText()).includes('Apache-2.0'),
    { timeoutMs: 3000, label: 'XLSX filter narrows rows' },
  );
  await page.locator('[data-testid="preview-xlsx-filter"]').fill('');
  await sheetTabs.nth(0).click();
  ctx.shots.push(await shot(page, 'S22-06-office-preview.png'));

  // 3. CSV (table + raw toggle)
  await openSourceInPreview(page, 'metrics.csv');
  await page.locator('[data-testid="preview-csv"]').waitFor({ state: 'visible', timeout: 8000 });
  assert.match(await page.locator('[data-testid="preview-csv-table"]').innerText(), /latency_ms/);
  await page.locator('[data-testid="preview-csv-mode-raw"]').click();
  await page.locator('[data-testid="preview-csv-raw"]').waitFor({ state: 'visible', timeout: 3000 });

  // 4. PPTX Outline preview
  await openSourceInPreview(page, path.basename(fixtures.pptxPath));
  await page.locator('[data-testid="preview-pptx-outline"]').waitFor({ state: 'visible', timeout: 8000 });
  const badgeText = await page.locator('[data-testid="preview-pptx-outline-badge"]').innerText();
  assert.match(badgeText, /Outline preview/i);
  assert.ok((await page.locator('[data-testid="preview-pptx-slide"]').count()) >= 3, 'PPTX shows cover + content slides');
  assert.match(await page.locator('[data-testid="preview-pptx-notes"]').first().innerText(), /Original file stays untouched/);
  await page.locator('[data-testid="preview-office-open-external"]').waitFor({ state: 'visible', timeout: 3000 });
  ctx.shots.push(await shot(page, 'S22-06b-office-pptx-outline.png'));

  // Light + RU variant for PPTX outline
  await page.evaluate(() =>
    window.qoder.settings.update({ appearance: { theme: 'parchment', themeMode: 'light', language: 'ru' } }),
  );
  await sleep(250);
  assert.match(await page.locator('[data-testid="preview-pptx-outline-badge"]').innerText(), /Контурный предпросмотр/i);
  ctx.shots.push(await shot(page, 'S22-06c-office-light-ru.png'));

  log('Scenario F PASS');
}

async function main() {
  const shortcutHygiene = startShortcutHygiene('S22B-E2E');
  assert.ok(fs.existsSync(GOOSE_BINARY), `goose.exe not found at ${GOOSE_BINARY}`);
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.mkdirSync(GOOSE_ROOT, { recursive: true });
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });

  const userGooseBefore = snapshotUserGooseDirs();
  const userAgentsDir = path.join(os.homedir(), '.agents');
  const userAgentsBefore = snapshotDir(userAgentsDir);
  const qoderVibeBefore = fs.existsSync(QODER_VIBE_APP_DIR)
    ? execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' })
    : '';

  const defaultCwd = path.join(GOOSE_ROOT, 'default-cwd');
  fs.mkdirSync(defaultCwd, { recursive: true });
  fs.writeFileSync(path.join(defaultCwd, 'README.md'), '# S22b Workspace\n');

  const fixtures = await createFixtures(defaultCwd);
  const mock = await startMockOpenAiServer(buildMockHandlers());
  const ctx = { mock, defaultCwd, fixtures, shots: [] };
  const allErrors = [];

  try {
    log('Launching Skein Electron app...');
    const inst = await launchQoderApp({ QODER_E2E_MOCK_URL: mock.baseUrl });
    let runErr = null;
    try {
      ctx.mainPage = inst.mainPage;
      ctx.electronApp = inst.electronApp;
      await setWindowSize(inst.electronApp, 1440, 860);
      await inst.mainPage.evaluate(() =>
        window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
      );
      await sleep(200);

      log('Starting mock task...');
      await startNewMockTaskSteady(inst.mainPage, { log });
      await setComposerPreset(inst.mainPage, 'fullAccess');

      // Attach PNG fixture via dialog stub to start the task and show it in RightDock -> Sources
      await attachViaDialog(inst.mainPage, inst.electronApp, [fixtures.pngPath]);
      await sendAndWait(inst.mainPage, 'S22B_ATTACH_FIXTURES start task', 'S22B_FIXTURES_READY', 60000);

      if (want('d')) await scenarioDCanvasAnnotations(ctx);
      if (want('e')) await scenarioEMcpApps(ctx);
      if (want('f')) await scenarioFOfficePreview(ctx);

      allErrors.push(...inst.errors);
    } catch (err) {
      runErr = err;
    } finally {
      try {
        await closeAndVerifyCleanExit(inst.electronApp, 'S22b Instance');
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
  for (const f of [
    path.join(GOOSE_ROOT, 'config', 'config.yaml'),
    ...walkFiles(USER_DATA_DIR).filter((x) => x.endsWith('.json') && !x.includes('Local Storage')),
  ]) {
    if (fs.existsSync(f)) assert.equal(hasUtf8Bom(f), false, `${path.relative(TMP_ROOT, f)} must NOT have UTF-8 BOM`);
  }
  assert.deepEqual(snapshotUserGooseDirs(), userGooseBefore, 'User Goose directories must remain untouched');
  assert.deepEqual(snapshotDir(userAgentsDir), userAgentsBefore, '~/.agents must remain untouched');
  if (fs.existsSync(QODER_VIBE_APP_DIR)) {
    const after = execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' });
    assert.equal(after, qoderVibeBefore, 'qoder-vibe-app must remain untouched');
  }
  if (!process.env.S22B_KEEP_TMP) fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s22b'), { recursive: true, force: true });
  shortcutHygiene.check();

  log('ALL S22B SCENARIOS (D, E, F) + HYGIENE PASSED (0 errors, clean exit).');
  for (const f of ctx.shots) log('shot:', f);
}

main().catch((err) => {
  console.error('[S22B-E2E] FAILED:', err);
  process.exit(1);
});
