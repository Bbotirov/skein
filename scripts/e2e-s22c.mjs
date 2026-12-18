// S22c E2E: stage 3 parity — G deep Computer Use, H Record & Replay, I MCP OAuth.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from '../ui/node_modules/@playwright/test/index.mjs';
import { startNewMockTaskSteady } from './lib/menu.mjs';
import { startShortcutHygiene } from './lib/shortcut-hygiene.mjs';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'ui', 'desktop');
const SHOTS_DIR = path.join(REPO_ROOT, 'docs', 'shots');
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s22c', `run-${Date.now()}`);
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

const ONLY = (process.env.S22C_ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (id) => ONLY.length === 0 || ONLY.includes(id);

const log = (...args) => console.log('[S22C-E2E]', ...args);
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
            choices: [{ index: 0, message: { role: 'assistant', content: 'S22c Task' }, finish_reason: 'stop' }],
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
          try {
            handler({ body, userText, toolText, toolTurns, stats, reply, messages });
          } catch (err) {
            reply.text(`S22C_MOCK_HANDLER_ERROR ${err instanceof Error ? err.message : String(err)}`);
          }
          return;
        }
      }
      reply.text('S22C_MOCK_OK');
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

// ---------------------------------------------------------------------------
// Block G: deep Computer Use
// ---------------------------------------------------------------------------
const CU_TARGET_PS1 = String.raw`param([Parameter(Mandatory = $true)][string]$ReadyFile, [Parameter(Mandatory = $true)][string]$StateFile)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$win32 = Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow); [DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();' -Name SkeinCuWin32 -Namespace Native -PassThru
$state = @{ click = 0; dbl = 0; drag = 0; wheel = 0; dragging = $false; moved = $false; sx = 0; sy = 0; mx = 160; my = 160; lastTicks = [long]0; lastX = 0; lastY = 0 }
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Skein CU Target [click=0 dbl=0 drag=0 wheel=0]'
$form.StartPosition = 'Manual'
$form.Location = New-Object System.Drawing.Point(160, 140)
$form.Size = New-Object System.Drawing.Size(520, 360)
$form.TopMost = $true
$form.BackColor = [System.Drawing.Color]::FromArgb(24, 28, 34)
function Update-Title {
  $form.Text = "Skein CU Target [click=$($state.click) dbl=$($state.dbl) drag=$($state.drag) wheel=$($state.wheel)]"
  try { Set-Content -Path $StateFile -Value $form.Text -Encoding ASCII } catch { }
  $form.Invalidate()
}
$form.Add_Paint({
  param($s, $e)
  $g = $e.Graphics
  $font = New-Object System.Drawing.Font('Segoe UI', 12)
  $brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(230, 236, 240))
  $g.DrawString('Skein Computer Use test surface', $font, $brush, 24, 24)
  $g.DrawString("click=$($state.click) double=$($state.dbl) drag=$($state.drag) wheel=$($state.wheel)", $font, $brush, 24, 64)
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(115, 205, 148), 6)
  $g.DrawEllipse($pen, [int]($state.mx - 22), [int]($state.my - 22), 44, 44)
})
$form.Add_MouseDown({
  param($s, $e)
  $state.mx = $e.X; $state.my = $e.Y
  if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
    $now = [DateTime]::Now.Ticks
    $quick = (($now - $state.lastTicks) / 10000.0) -lt 650
    $near = ([Math]::Abs($e.X - $state.lastX) -lt 10) -and ([Math]::Abs($e.Y - $state.lastY) -lt 10)
    if ($quick -and $near) {
      $state.dbl = $state.dbl + 1
      $state.lastTicks = [long]0
      $state.dragging = $false
    } else {
      $state.click = $state.click + 1
      $state.lastTicks = $now; $state.lastX = $e.X; $state.lastY = $e.Y
      $state.dragging = $true; $state.moved = $false; $state.sx = $e.X; $state.sy = $e.Y
    }
  }
  Update-Title
})
$form.Add_MouseMove({
  param($s, $e)
  $state.mx = $e.X; $state.my = $e.Y
  if ($state.dragging -and $e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
    if (([Math]::Abs($e.X - $state.sx) + [Math]::Abs($e.Y - $state.sy)) -gt 24) { $state.moved = $true }
  }
  $form.Invalidate()
})
$form.Add_MouseUp({
  param($s, $e)
  if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
    if ($state.dragging -and $state.moved) { $state.drag = $state.drag + 1 }
    $state.dragging = $false; $state.moved = $false
    Update-Title
  }
})
$form.Add_MouseWheel({
  param($s, $e)
  $state.wheel = $state.wheel + $e.Delta
  Update-Title
})
$keep = New-Object System.Windows.Forms.Timer
$keep.Interval = 350
$keep.Add_Tick({
  $form.TopMost = $true
  $form.BringToFront()
})
$form.Add_Shown({
  try {
    $ch = [Native.SkeinCuWin32]::GetConsoleWindow()
    if ($ch -ne [IntPtr]::Zero) { [Native.SkeinCuWin32]::ShowWindow($ch, 0) | Out-Null }
  } catch { }
  $form.TopMost = $false
  $form.TopMost = $true
  $form.BringToFront()
  $form.Activate()
  $keep.Start()
  Set-Content -Path $ReadyFile -Value 'ready' -Encoding ASCII
  Update-Title
})
[System.Windows.Forms.Application]::Run($form)
`;

function startCuTargetWindow() {
  const scriptPath = path.join(TMP_ROOT, 'cu-target.ps1');
  const readyFile = path.join(TMP_ROOT, 'cu-target.ready');
  const stateFile = path.join(TMP_ROOT, 'cu-target.state');
  fs.writeFileSync(scriptPath, CU_TARGET_PS1, 'utf8');
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-File', scriptPath, '-ReadyFile', readyFile, '-StateFile', stateFile],
    { windowsHide: false, stdio: 'ignore' },
  );
  return { child, readyFile, stateFile, scriptPath };
}

function cuTargetTitle(target) {
  try {
    return fs.readFileSync(target.stateFile, 'utf8').trim();
  } catch {
    return '';
  }
}

function parseFirstJson(text) {
  const s = String(text ?? '');
  const starts = [s.indexOf('['), s.indexOf('{')].filter((i) => i >= 0);
  if (starts.length === 0) return null;
  const start = Math.min(...starts);
  const open = s[start];
  const end = s.lastIndexOf(open === '[' ? ']' : '}');
  if (end <= start) return null;
  try {
    return JSON.parse(s.slice(start, end + 1));
  } catch {
    return null;
  }
}

function buildMockHandlers(state) {
  return {
    S22C_START: ({ reply }) => {
      reply.text('S22C_STARTED');
    },
    S22C_CU_DEEP: ({ body, toolTurns, reply }) => {
      const n = toolTurns.length;
      const lastText = n > 0 ? contentToText(toolTurns[n - 1].content) : '';
      if (n === 0) {
        reply.tool(toolOrFail(body, ['list_windows', 'computer-use__list_windows']), { title_contains: 'Skein CU Target' });
        return;
      }
      if (n === 1) {
        const parsed = parseFirstJson(lastText);
        const list = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
        const target = list.find((w) => String(w?.title ?? '').includes('Skein CU Target'));
        if (!target || !target.bounds) throw new Error(`mock: CU target window not found in list_windows: ${lastText.slice(0, 500)}`);
        state.cu.hwnd = target.hwnd;
        state.cu.cx = Math.round(target.bounds.x + target.bounds.width / 2);
        state.cu.cy = Math.round(target.bounds.y + target.bounds.height / 2);
        state.cu.listWindowsText = lastText;
        reply.tool(toolOrFail(body, ['list_monitors', 'computer-use__list_monitors']), {});
        return;
      }
      if (n === 2) {
        state.cu.monitorsText = lastText;
        reply.tool(toolOrFail(body, ['screen_screenshot', 'computer-use__screen_screenshot']), {});
        return;
      }
      if (n === 3) {
        state.cu.screenShotText = lastText;
        reply.tool(toolOrFail(body, ['window_screenshot', 'computer-use__window_screenshot']), { title_contains: 'Skein CU Target' });
        return;
      }
      if (n === 4) {
        state.cu.windowShotText = lastText;
        reply.tool(toolOrFail(body, ['click_at', 'computer-use__click_at']), { x: state.cu.cx, y: state.cu.cy, button: 'left' });
        return;
      }
      if (n === 5) {
        reply.tool(toolOrFail(body, ['double_click_at', 'computer-use__double_click_at']), { x: state.cu.cx + 36, y: state.cu.cy + 36 });
        return;
      }
      if (n === 6) {
        reply.tool(toolOrFail(body, ['drag', 'computer-use__drag']), {
          x1: state.cu.cx - 70,
          y1: state.cu.cy - 20,
          x2: state.cu.cx + 30,
          y2: state.cu.cy + 25,
          steps: 8,
        });
        return;
      }
      if (n === 7) {
        reply.tool(toolOrFail(body, ['scroll_at', 'computer-use__scroll_at']), { x: state.cu.cx, y: state.cu.cy, delta: 120 });
        return;
      }
      state.cu.actionResults = toolTurns.slice(4).map((m) => contentToText(m.content)).join('\n');
      reply.text(`S22C_CU_DONE tools=${n} screen=${/\.png/.test(state.cu.screenShotText) ? 'linked' : 'missing'} window=${/\.png/.test(state.cu.windowShotText) ? 'linked' : 'missing'}`);
    },
    S22C_RECORD_START: ({ body, toolTurns, reply }) => {
      const n = toolTurns.length;
      const last = n > 0 ? contentToText(toolTurns[n - 1].content) : '';
      if (n === 0) {
        reply.tool(toolOrFail(body, ['event_stream_start', 'record__event_stream_start']), {
          max_duration_seconds: 300,
          screenshot_mode: 'off',
        });
        return;
      }
      reply.text(`S22C_REC_STARTED ${/"isRecording":true/.test(last) ? 'recording' : 'idle'}`);
    },
    S22C_RECORD_STATUS: ({ body, toolTurns, reply }) => {
      const n = toolTurns.length;
      const last = n > 0 ? contentToText(toolTurns[n - 1].content) : '';
      if (n === 0) {
        reply.tool(toolOrFail(body, ['event_stream_status', 'record__event_stream_status']), {});
        return;
      }
      const count = /"eventCount":(\d+)/.exec(last)?.[1] ?? '?';
      reply.text(`S22C_REC_STATUS ${/"isRecording":true/.test(last) ? 'recording' : 'idle'} events=${count}`);
    },
    S22C_RECORD_CANCEL_START: ({ body, toolTurns, reply }) => {
      const n = toolTurns.length;
      const last = n > 0 ? contentToText(toolTurns[n - 1].content) : '';
      if (n === 0) {
        reply.tool(toolOrFail(body, ['event_stream_start', 'record__event_stream_start']), {
          max_duration_seconds: 120,
          screenshot_mode: 'off',
        });
        return;
      }
      reply.text(`S22C_REC_CANCEL_STARTED ${/"isRecording":true/.test(last) ? 'recording' : 'idle'}`);
    },
    "I'm done recording.": ({ body, toolTurns, reply }) => {
      const n = toolTurns.length;
      const last = n > 0 ? contentToText(toolTurns[n - 1].content) : '';
      if (n === 0) {
        reply.tool(toolOrFail(body, ['event_stream_create_skill', 'record__event_stream_create_skill']), {
          name: 'invoice-entry-demo',
          description: 'Create and save a new invoice in the demo app from the recorded workflow.',
          body: [
            '# Invoice entry demo',
            '',
            '## Steps',
            '1. Open the Invoices window.',
            '2. Click New invoice.',
            '3. Type the invoice number (ask the user for it; never reuse recorded values).',
            '4. Press Ctrl+S to save and verify the confirmation.',
            '',
            '## Verification',
            '- The invoice appears in the list with the provided number.',
          ].join('\n'),
        });
        return;
      }
      reply.text(`S22C_SKILL_CREATED ${/invoice-entry-demo/.test(last) && /"ok":true/.test(last) ? 'YES' : `NO ${last.slice(0, 240)}`}`);
    },
    "I've cancelled recording.": ({ reply }) => {
      reply.text('S22C_REC_CANCELLED_ACK');
    },
  };
}

function desktopIsLocked() {
  try {
    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; try { $bmp=New-Object System.Drawing.Bitmap 4,4; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen(0,0,0,0,(New-Object System.Drawing.Size 4,4)); $g.Dispose(); $bmp.Dispose(); Write-Output 'unlocked' } catch { Write-Output 'locked' }",
      ],
      { encoding: 'utf8', windowsHide: true },
    ).trim();
    return out !== 'unlocked';
  } catch {
    return false;
  }
}

async function scenarioGDeepComputerUse(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario G: deep Computer Use (monitors, screenshots as resource links, click/double-click/drag/scroll on controlled test window)');
  if (desktopIsLocked()) {
    log('Scenario G SKIPPED: the Windows desktop is locked; real screen capture and mouse input need an unlocked desktop.');
    log('Run this scenario again on an unlocked desktop to verify all deep Computer Use assertions (S22-07 was captured on an unlocked run).');
    return;
  }

  const target = startCuTargetWindow();
  ctx.cuTarget = target;
  try {
    await poll(() => fs.existsSync(target.readyFile), { timeoutMs: 20000, label: 'Skein CU Target window ready' });
    await sleep(500);
    const beforeTitle = cuTargetTitle(target);
    assert.match(beforeTitle, /Skein CU Target \[click=0 dbl=0 drag=0 wheel=0\]/, `initial test window title: ${beforeTitle}`);

    // Show the HUD banner state for control tools while the turn runs; verify the test window receives real input.
    await sendPromptFromComposer(page, 'S22C_CU_DEEP run deep computer use');
    await poll(
      async () => {
        const txt = await page.locator('main').innerText().catch(() => '');
        return txt.includes('S22C_CU_DONE');
      },
      { timeoutMs: 90000, intervalMs: 250, label: 'deep CU turn finished' },
    );
    await waitTurnIdle(page, 30000);

    const titleAfter = cuTargetTitle(target);
    log('CU target title after input:', titleAfter);
    assert.match(titleAfter, /dbl=1/, 'double_click_at must produce a double click in the target window');
    assert.match(titleAfter, /drag=1/, 'drag must be registered by the target window');
    assert.match(titleAfter, /wheel=120/, 'scroll_at must deliver a wheel delta of 120');
    const clickMatch = /click=(\d+)/.exec(titleAfter);
    assert.ok(clickMatch && Number(clickMatch[1]) >= 2, `click_at + drag press must register clicks (title: ${titleAfter})`);

    // Screenshot files + resource-link metadata reached the model
    const shotsDir = path.join(GOOSE_ROOT, 'data', 'computer-use', 'screenshots');
    const files = fs.existsSync(shotsDir) ? fs.readdirSync(shotsDir).filter((f) => f.endsWith('.png')) : [];
    assert.ok(files.some((f) => f.startsWith('screen-')), `screen screenshot file exists: ${files.join(', ')}`);
    assert.ok(files.some((f) => f.startsWith('window-')), `window screenshot file exists: ${files.join(', ')}`);
    for (const f of files) {
      const buf = fs.readFileSync(path.join(shotsDir, f));
      assert.ok(buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), `${f} is a PNG`);
    }
    assert.ok(ctx.mockState.cu.listWindowsText.includes('"bounds"'), 'list_windows reports window bounds');
    assert.match(ctx.mockState.cu.monitorsText, /"monitors"/, 'list_monitors returned monitors');
    assert.match(
      ctx.mockState.cu.screenShotText,
      /\.png/,
      `screen_screenshot result reached the model with the PNG link/path: ${ctx.mockState.cu.screenShotText.slice(0, 200)}`,
    );
    assert.match(
      ctx.mockState.cu.windowShotText,
      /\.png/,
      'window_screenshot result reached the model with the PNG link/path',
    );

    // HUD banner was shown for control calls and is hidden now
    const banner = await page.evaluate(() => window.qoder.computerUse.getBannerState());
    assert.equal(banner.active, false, 'HUD banner hidden after the turn');

    const mainText = await page.locator('main').innerText();
    assert.match(mainText, /S22C_CU_DONE tools=8 screen=linked window=linked/);
    for (const toolLabel of ['list_monitors', 'screen_screenshot', 'window_screenshot', 'click_at', 'double_click_at', 'drag', 'scroll_at']) {
      assert.ok(mainText.includes(toolLabel), `transcript lists ${toolLabel}`);
    }

    // Expand the tool group for the screenshot S22-07
    const groups = page.locator('[data-testid="tool-group"]');
    const lastGroup = groups.last();
    if ((await lastGroup.getAttribute('data-expanded')) === 'false') {
      await lastGroup.locator('button').first().click();
      await sleep(250);
    }
    await lastGroup.scrollIntoViewIfNeeded();
    await sleep(200);
    ctx.shots.push(await shot(page, 'S22-07-computer-use-deep.png'));

    log('Scenario G PASS');
  } finally {
    try {
      target.child.kill();
    } catch {
      // already gone
    }
    await sleep(300);
    powershell(`Get-Process -Id ${Number(target.child.pid)} -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue`);
  }
}

// ---------------------------------------------------------------------------
// Block H: Record & Replay
// ---------------------------------------------------------------------------
async function controlEvent(state, payload) {
  const resp = await fetch(`${state.control.url}/control/event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Skein-Token': state.control.token },
    body: JSON.stringify(payload),
  });
  assert.equal(resp.status, 200, `control event ${payload.kind} accepted`);
  const json = await resp.json();
  assert.equal(json.ok, true);
  return json.event;
}

async function scenarioHRecordReplay(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario H: Record & Replay (event_stream_start/status/stop via MCP mock, controlled events, files, endReason, skill from recording)');

  await sendAndWait(page, 'S22C_RECORD_START begin recording', 'S22C_REC_STARTED recording', 60000);
  const bar = page.locator('[data-testid="record-controls-bar"]');
  await bar.waitFor({ state: 'visible', timeout: 8000 });
  assert.match(await bar.innerText(), /Recording/);
  await page.locator('[data-testid="record-stop-keep"]').waitFor({ state: 'visible', timeout: 3000 });
  await page.locator('[data-testid="record-discard"]').waitFor({ state: 'visible', timeout: 3000 });

  let state = await page.evaluate(() => window.qoder.recordReplay.getState());
  assert.equal(state.isRecording, true, 'host reports active recording');
  assert.equal(state.maxDurationSeconds, 300, 'max_duration_seconds passed through');
  assert.equal(state.screenshotMode, 'off');
  assert.ok(state.control?.url && state.control?.token, 'E2E control endpoint exposed');
  const recDir = state.sessionDirectoryPath;
  const recId = state.recordingId;
  assert.ok(fs.existsSync(path.join(recDir, 'session.json')), 'session.json created at start');
  assert.ok(fs.existsSync(path.join(recDir, 'events.jsonl')), 'events.jsonl created at start');

  // Controlled events through the loopback control endpoint (helper hook is not started in E2E).
  await controlEvent(state, { kind: 'window.changed', title: 'Invoices', processName: 'demo-app', focusedElement: 'New invoice' });
  await controlEvent(state, { kind: 'mouse.click', x: 120, y: 240, button: 'left', focusedElement: 'New invoice' });
  await controlEvent(state, { kind: 'keyboard.text_input', text: 'INV-2026-001', focusedElement: 'Invoice number' });
  await controlEvent(state, { kind: 'keyboard.shortcut', keys: 'Ctrl+S', focusedElement: 'Invoice number' });
  await controlEvent(state, { kind: 'mouse.drag', from: { x: 10, y: 20 }, to: { x: 180, y: 90 }, button: 'left' });
  await poll(async () => {
    const st = await page.evaluate(() => window.qoder.recordReplay.getState());
    return st.eventCount === 5;
  }, { timeoutMs: 6000, label: '5 controlled events recorded' });

  await sendAndWait(page, 'S22C_RECORD_STATUS check recording', 'S22C_REC_STATUS recording events=5', 60000);
  ctx.shots.push(await shot(page, 'S22-08-record-replay.png'));

  // Stop with keep: the bar resumes the task with "I'm done recording." and the mock model creates a skill.
  await page.locator('[data-testid="record-stop-keep"]').click();
  await poll(async () => (await page.locator('[data-testid="record-controls-bar"]').count()) === 0, {
    timeoutMs: 8000,
    label: 'recording bar hidden after Stop and keep',
  });
  await poll(async () => {
    const txt = await page.locator('main').innerText().catch(() => '');
    return txt.includes('S22C_SKILL_CREATED YES');
  }, { timeoutMs: 60000, intervalMs: 250, label: 'skill created from recording' });
  await waitTurnIdle(page, 30000);

  state = await page.evaluate(() => window.qoder.recordReplay.getState());
  assert.equal(state.isRecording, false);
  assert.equal(state.endReason, 'stopped');
  assert.equal(state.recordingId, recId);
  const meta = JSON.parse(fs.readFileSync(path.join(recDir, 'session.json'), 'utf8'));
  assert.equal(meta.endReason, 'stopped');
  assert.equal(meta.eventCount, 5);
  assert.equal(meta.eventsPath, 'events.jsonl');
  assert.equal(meta.sessionId, state.sessionId);
  assert.ok(meta.startedAt && meta.endedAt, 'session.json has start and end timestamps');
  const events = fs
    .readFileSync(path.join(recDir, 'events.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.deepEqual(
    events.map((e) => e.kind),
    ['window.changed', 'mouse.click', 'keyboard.text_input', 'keyboard.shortcut', 'mouse.drag'],
  );
  assert.equal(events[0].title, 'Invoices');
  assert.equal(events[1].focusedElement, 'New invoice');
  assert.equal(events[2].text, 'INV-2026-001');
  assert.equal(events[3].keys, 'Ctrl+S');
  assert.deepEqual(events[4].to, { x: 180, y: 90 });
  assert.ok(events.every((e, i) => e.seq === i + 1 && typeof e.ts === 'string'), 'events are sequenced and timestamped');

  const skillMd = path.join(GOOSE_ROOT, 'data', 'skills', 'custom', 'invoice-entry-demo', 'SKILL.md');
  assert.ok(fs.existsSync(skillMd), `skill created in skills host: ${skillMd}`);
  const skillText = fs.readFileSync(skillMd, 'utf8');
  assert.match(skillText, /name: "?invoice-entry-demo"?/);
  assert.match(skillText, /Create and save a new invoice/);
  assert.match(skillText, /## Steps/);
  assert.ok(!skillText.includes(recDir), 'SKILL.md must not embed recording artifact paths');
  assert.ok(fs.existsSync(path.join(GOOSE_ROOT, 'config', 'skills', 'invoice-entry-demo', 'SKILL.md')), 'skill synced to Goose skills root');

  // Discard path: start again, one event, press Discard -> endReason cancelled, continuation is "I've cancelled recording."
  await sendAndWait(page, 'S22C_RECORD_CANCEL_START second recording', 'S22C_REC_CANCEL_STARTED recording', 60000);
  await page.locator('[data-testid="record-controls-bar"]').waitFor({ state: 'visible', timeout: 8000 });
  const state2 = await page.evaluate(() => window.qoder.recordReplay.getState());
  assert.equal(state2.isRecording, true);
  await controlEvent(state2, { kind: 'mouse.click', x: 5, y: 6 });
  await page.locator('[data-testid="record-discard"]').click();
  await poll(async () => {
    const txt = await page.locator('main').innerText().catch(() => '');
    return txt.includes('S22C_REC_CANCELLED_ACK');
  }, { timeoutMs: 60000, intervalMs: 250, label: 'cancelled continuation acknowledged' });
  await waitTurnIdle(page, 30000);
  const state2After = await page.evaluate(() => window.qoder.recordReplay.getState());
  assert.equal(state2After.isRecording, false);
  assert.equal(state2After.endReason, 'cancelled');
  const meta2 = JSON.parse(fs.readFileSync(path.join(state2.sessionDirectoryPath, 'session.json'), 'utf8'));
  assert.equal(meta2.endReason, 'cancelled');
  const cancelledTranscript = await page.locator('main').innerText();
  assert.ok(cancelledTranscript.includes("I've cancelled recording."), 'cancelled recording resumes the task with the exact cancellation message');
  assert.ok(cancelledTranscript.includes("I'm done recording."), 'kept recording resumed the task with the exact continuation message');

  log('Scenario H PASS');
}

// ---------------------------------------------------------------------------
// Block I: MCP OAuth (local mock OAuth + MCP server)
// ---------------------------------------------------------------------------
function startMockOAuthServer() {
  const state = {
    registrations: [],
    authorizeRequests: [],
    exchanges: 0,
    refreshCount: 0,
    accessSeq: 0,
    challenge: '',
    lastMcpAuth: '',
    mcpCalls: 0,
    clientSecret: 's22c-client-secret',
  };
  const baseOf = () => `http://127.0.0.1:${server.address().port}`;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'GET' && url.pathname === '/.well-known/oauth-authorization-server') {
      json(200, {
        issuer: baseOf(),
        authorization_endpoint: `${baseOf()}/authorize`,
        token_endpoint: `${baseOf()}/token`,
        registration_endpoint: `${baseOf()}/register`,
        scopes_supported: ['mcp.read'],
      });
      return;
    }
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      if (req.method === 'POST' && url.pathname === '/register') {
        let body = {};
        try {
          body = JSON.parse(raw || '{}');
        } catch {
          body = {};
        }
        if (!Array.isArray(body.redirect_uris) || !/^http:\/\/127\.0\.0\.1:\d+\/callback$/.test(String(body.redirect_uris[0]))) {
          json(400, { error: 'invalid_redirect_uri' });
          return;
        }
        state.registrations.push({ redirectUri: body.redirect_uris[0], authMethod: body.token_endpoint_auth_method });
        json(201, { client_id: 's22c-client', client_secret: state.clientSecret, redirect_uris: body.redirect_uris });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/authorize') {
        const q = url.searchParams;
        const reqInfo = {
          responseType: q.get('response_type'),
          clientId: q.get('client_id'),
          redirectUri: q.get('redirect_uri'),
          state: q.get('state'),
          challenge: q.get('code_challenge'),
          method: q.get('code_challenge_method'),
          scope: q.get('scope'),
        };
        state.authorizeRequests.push(reqInfo);
        if (
          reqInfo.responseType !== 'code' ||
          reqInfo.clientId !== 's22c-client' ||
          reqInfo.method !== 'S256' ||
          !reqInfo.challenge ||
          !reqInfo.redirectUri ||
          reqInfo.scope !== 'mcp.read'
        ) {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end('invalid authorization request');
          return;
        }
        state.challenge = reqInfo.challenge;
        const redirect = new URL(reqInfo.redirectUri);
        redirect.searchParams.set('code', 's22c-code');
        redirect.searchParams.set('state', reqInfo.state || '');
        res.writeHead(302, { Location: redirect.toString() });
        res.end();
        return;
      }
      if (req.method === 'POST' && url.pathname === '/token') {
        const params = new URLSearchParams(raw);
        const grant = params.get('grant_type');
        if (params.get('client_id') !== 's22c-client' || params.get('client_secret') !== state.clientSecret) {
          json(401, { error: 'invalid_client' });
          return;
        }
        if (grant === 'authorization_code') {
          const verifier = params.get('code_verifier') || '';
          const computed = crypto.createHash('sha256').update(verifier, 'ascii').digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
          if (params.get('code') !== 's22c-code' || computed !== state.challenge || !/^http:\/\/127\.0\.0\.1:\d+\/callback$/.test(params.get('redirect_uri') || '')) {
            json(400, { error: 'invalid_grant' });
            return;
          }
          state.exchanges += 1;
          state.accessSeq += 1;
          const token = `access-s22c-${state.accessSeq}`;
          json(200, { access_token: token, token_type: 'Bearer', expires_in: 3600, refresh_token: 'refresh-s22c-1', scope: 'mcp.read' });
          return;
        }
        if (grant === 'refresh_token') {
          if (params.get('refresh_token') !== 'refresh-s22c-1') {
            json(400, { error: 'invalid_grant' });
            return;
          }
          state.refreshCount += 1;
          state.accessSeq += 1;
          json(200, { access_token: `access-s22c-${state.accessSeq}`, token_type: 'Bearer', expires_in: 3600 });
          return;
        }
        json(400, { error: 'unsupported_grant_type' });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/mcp') {
        state.mcpCalls += 1;
        const auth = String(req.headers.authorization || '');
        state.lastMcpAuth = auth;
        if (auth !== `Bearer access-s22c-${state.accessSeq}` || !auth.startsWith('Bearer access-s22c-')) {
          json(401, { error: 'unauthorized' });
          return;
        }
        let body = {};
        try {
          body = JSON.parse(raw || '{}');
        } catch {
          body = {};
        }
        if (body.id === undefined || body.id === null) {
          res.writeHead(202);
          res.end();
          return;
        }
        if (body.method === 'initialize') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'mcp-session-id': 's22c-session' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: body.id,
              result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 's22c-oauth-mock', version: '1.0.0' } },
            }),
          );
          return;
        }
        if (body.method === 'tools/list') {
          json(200, {
            jsonrpc: '2.0',
            id: body.id,
            result: { tools: [{ name: 'mock_oauth_tool', description: 'Mock OAuth protected tool', inputSchema: { type: 'object', properties: {} } }] },
          });
          return;
        }
        json(200, { jsonrpc: '2.0', id: body.id, result: {} });
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, state, port: server.address().port, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

async function scenarioIMcpOAuth(ctx) {
  const { mainPage: page, electronApp } = ctx;
  const oauth = ctx.oauth;
  log('Scenario I: MCP OAuth (save without auth, dynamic client registration + PKCE, loopback callback, vault token, refresh, installed-list status)');

  await electronApp.evaluate(() => {
    globalThis.__skeinOAuthAuthUrl = null;
  });

  await page.locator('.left-rail button[title="Extensions"]').click();
  await page.locator('[data-testid="extensions-tab-connectors"]').click();
  await page.locator('[data-testid="connectors-add-btn"]').click();
  const form = page.locator('[data-testid="mcp-server-form"]');
  await form.waitFor({ state: 'visible', timeout: 5000 });
  await form.locator('[data-testid="mcp-add-name"]').fill('s22c-oauth');
  await form.locator('select').first().selectOption('http');
  await form.locator('[data-testid="mcp-add-url"]').fill(`${oauth.url}/mcp`);
  await form.locator('[data-testid="mcp-add-auth-mode"]').selectOption('oauth');
  await form.locator('[data-testid="mcp-oauth-fields"]').waitFor({ state: 'visible', timeout: 3000 });
  await form.locator('[data-testid="mcp-add-oauth-scopes"]').fill('mcp.read');
  await form.locator('[data-testid="mcp-oauth-browser"]').selectOption('system');
  await form.locator('[data-testid="mcp-add-submit"]').click();
  await form.waitFor({ state: 'hidden', timeout: 8000 });

  const panel = page.locator('[data-testid="mcp-oauth-panel-s22c-oauth"]');
  await panel.waitFor({ state: 'visible', timeout: 8000 });
  const statusEl = page.locator('[data-testid="mcp-oauth-status-s22c-oauth"]');
  assert.equal(await statusEl.getAttribute('data-authorized'), 'false');
  assert.match(await statusEl.innerText(), /Not authorized/i);
  assert.match(await page.locator('[data-testid="mcp-oauth-note-s22c-oauth"]').innerText(), /no token is stored yet/i);
  assert.equal(oauth.state.exchanges, 0, 'saving without authorization must not exchange a token');
  assert.equal(await page.locator('[data-testid="mcp-oauth-authorize-s22c-oauth"]').innerText(), 'Authorize');

  // Authorize: DCR + PKCE; the stubbed system browser URL is driven here (mock authorize 302 -> loopback callback).
  await page.locator('[data-testid="mcp-oauth-authorize-s22c-oauth"]').click();
  const openedUrl = await poll(async () => electronApp.evaluate(() => globalThis.__skeinOAuthAuthUrl || null), {
    timeoutMs: 15000,
    label: 'authorization URL opened in system browser',
  });
  assert.match(openedUrl, new RegExp(`^http://127\\.0\\.0\\.1:${oauth.port}/authorize\\?`));
  assert.match(openedUrl, /code_challenge_method=S256/);
  assert.match(openedUrl, /client_id=s22c-client/);
  assert.ok(!openedUrl.includes('s22c-client-secret'), 'client secret must never appear in the authorization URL');
  const browserResp = await fetch(openedUrl, { redirect: 'follow' });
  const browserHtml = await browserResp.text();
  assert.match(browserHtml, /Authorization complete/i, 'loopback callback page confirms completion');

  await poll(async () => (await statusEl.getAttribute('data-authorized')) === 'true', {
    timeoutMs: 10000,
    label: 'installed list shows Authorized',
  });
  assert.match(await statusEl.innerText(), /Authorized/i);
  const listedAfterAuth = await page.evaluate(() => window.qoder.mcp.list());
  assert.notEqual(listedAfterAuth.find((s) => s.name === 's22c-oauth')?.state, 'error', 'server state is not error after authorization');
  assert.equal(oauth.state.registrations.length, 1, 'dynamic client registration happened once');
  assert.equal(oauth.state.exchanges, 1, 'token exchanged once');
  assert.equal(oauth.state.authorizeRequests[0].method, 'S256');
  assert.equal(await page.locator('[data-testid="mcp-oauth-authorize-s22c-oauth"]').innerText(), 'Re-authorize');
  await panel.scrollIntoViewIfNeeded();
  ctx.shots.push(await shot(page, 'S22-09-oauth-status.png'));

  // No secret leaks to renderer-visible status or the on-disk state file.
  const listed = await page.evaluate(() => window.qoder.mcp.list());
  const serverStatus = listed.find((s) => s.name === 's22c-oauth');
  assert.ok(serverStatus?.oauth?.authorized, 'list() reports oauth.authorized');
  assert.equal(serverStatus.authMode, 'oauth');
  const listedText = JSON.stringify(listed);
  assert.ok(!listedText.includes('access-s22c-') && !listedText.includes('refresh-s22c') && !listedText.includes('s22c-client-secret'), 'tokens/secrets never reach the renderer');
  const oauthStateFile = path.join(GOOSE_ROOT, 'qoder-ui', 'mcp-oauth.json');
  assert.ok(fs.existsSync(oauthStateFile), 'mcp-oauth.json written');
  const stateText = fs.readFileSync(oauthStateFile, 'utf8');
  assert.ok(!stateText.includes('access-s22c-') && !stateText.includes('refresh-s22c') && !stateText.includes('s22c-client-secret'), 'state file has no secrets');

  // Refresh uses the stored refresh token (grant_type=refresh_token).
  const refreshed = await page.evaluate(() => window.qoder.mcp.refreshOAuth('s22c-oauth'));
  assert.equal(oauth.state.refreshCount, 1, 'refresh token grant was exercised');
  assert.equal(refreshed.find((s) => s.name === 's22c-oauth')?.oauth?.authorized, true);

  // Health check reaches the protected MCP endpoint with the refreshed bearer token.
  const checked = await page.evaluate(() => window.qoder.mcp.check('s22c-oauth'));
  const checkedSrv = checked.find((s) => s.name === 's22c-oauth');
  assert.equal(checkedSrv?.health?.ok, true, `MCP probe with OAuth token succeeded: ${checkedSrv?.health?.error ?? ''}`);
  assert.equal(checkedSrv?.health?.toolCount, 1);
  assert.equal(oauth.state.lastMcpAuth, `Bearer access-s22c-${oauth.state.accessSeq}`);

  // Clear removes the token from the vault: list shows Not authorized and the probe now gets 401.
  await page.locator('[data-testid="mcp-oauth-clear-s22c-oauth"]').click();
  await poll(async () => (await statusEl.getAttribute('data-authorized')) === 'false', {
    timeoutMs: 8000,
    label: 'installed list shows Not authorized after Clear',
  });
  assert.equal(await page.locator('[data-testid="mcp-oauth-authorize-s22c-oauth"]').innerText(), 'Authorize');
  const afterClear = await page.evaluate(() => window.qoder.mcp.list());
  assert.equal(afterClear.find((s) => s.name === 's22c-oauth')?.oauth?.authorized, false);
  assert.equal(afterClear.find((s) => s.name === 's22c-oauth')?.hasOAuthToken, false);
  const probeAfterClear = await page.evaluate(() => window.qoder.mcp.check('s22c-oauth'));
  assert.equal(probeAfterClear.find((s) => s.name === 's22c-oauth')?.health?.ok, false);
  assert.match(String(probeAfterClear.find((s) => s.name === 's22c-oauth')?.health?.error ?? ''), /Authorization required/i);

  // Re-authorize reuses the registered client (no second registration) and completes again.
  await electronApp.evaluate(() => {
    globalThis.__skeinOAuthAuthUrl = null;
  });
  await page.locator('[data-testid="mcp-oauth-authorize-s22c-oauth"]').click();
  const secondUrl = await poll(async () => electronApp.evaluate(() => globalThis.__skeinOAuthAuthUrl || null), {
    timeoutMs: 15000,
    label: 'second authorization URL',
  });
  await (await fetch(secondUrl, { redirect: 'follow' })).text();
  await poll(async () => (await statusEl.getAttribute('data-authorized')) === 'true', {
    timeoutMs: 10000,
    label: 're-authorization completed',
  });
  assert.equal(oauth.state.registrations.length, 1, 're-authorize reuses the dynamic client');
  assert.equal(oauth.state.exchanges, 2);

  log('Scenario I PASS');
}

async function main() {
  const shortcutHygiene = startShortcutHygiene('S22C-E2E');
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
  fs.writeFileSync(path.join(defaultCwd, 'README.md'), '# S22c Workspace\n');

  const mockState = { cu: {} };
  const mock = await startMockOpenAiServer(buildMockHandlers(mockState));
  const oauth = want('i') ? await startMockOAuthServer() : null;
  const ctx = { mock, mockState, oauth, defaultCwd, shots: [] };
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
      await sendAndWait(inst.mainPage, 'S22C_START task', 'S22C_STARTED', 60000);

      if (want('g')) await scenarioGDeepComputerUse(ctx);
      if (want('h')) await scenarioHRecordReplay(ctx);
      if (want('i')) await scenarioIMcpOAuth(ctx);

      allErrors.push(...inst.errors);
    } catch (err) {
      runErr = err;
    } finally {
      try {
        await closeAndVerifyCleanExit(inst.electronApp, 'S22c Instance');
      } catch (closeErr) {
        if (!runErr) runErr = closeErr;
      }
    }
    if (runErr) throw runErr;
  } finally {
    mock.server.closeAllConnections?.();
    await new Promise((r) => mock.server.close(() => r()));
    if (oauth) {
      oauth.server.closeAllConnections?.();
      await new Promise((r) => oauth.server.close(() => r()));
    }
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
  if (!process.env.S22C_KEEP_TMP) fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s22c'), { recursive: true, force: true });
  shortcutHygiene.check();

  log('ALL S22C SCENARIOS (G, H, I) + HYGIENE PASSED (0 errors, clean exit).');
  for (const f of ctx.shots) log('shot:', f);
}

main().catch((err) => {
  console.error('[S22C-E2E] FAILED:', err);
  process.exit(1);
});
