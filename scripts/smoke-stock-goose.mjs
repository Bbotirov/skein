import { chromium } from '../ui/node_modules/@playwright/test/index.mjs';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'ui', 'desktop');
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-stock-goose');
const GOOSE_ROOT = path.join(TMP_ROOT, 'goose');
const USER_DATA_DIR = path.join(TMP_ROOT, 'userdata');
const SHOT_PATH = path.join(REPO_ROOT, 'docs', 'shots', 'S16-00-stock-goose.png');

function snapshotTree(dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = [];
  const walk = (cur) => {
    for (const item of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, item.name);
      const st = fs.statSync(full);
      entries.push(`${full}|${st.mtimeMs}|${st.size}`);
      if (item.isDirectory()) walk(full);
    }
  };
  walk(dir);
  return entries.sort();
}

function killProcessTree(pid) {
  if (!pid) return;
  try {
    execFileSync('taskkill', ['/F', '/T', '/PID', String(pid)], { stdio: 'ignore' });
  } catch {
    // Process may have exited already
  }
}

function countGooseProcesses() {
  try {
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq goose.exe', '/FO', 'CSV', '/NH'], {
      encoding: 'utf8',
    });
    return out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.toLowerCase().includes('goose.exe')).length;
  } catch {
    return 0;
  }
}

async function main() {
  const beforeBlockGoose = snapshotTree(path.join(process.env.APPDATA || '', 'Block', 'goose'));
  const beforeAppDataGoose = snapshotTree(path.join(process.env.APPDATA || '', 'Goose'));
  const beforeConfigGoose = snapshotTree(path.join(os.homedir(), '.config', 'goose'));

  fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  fs.mkdirSync(GOOSE_ROOT, { recursive: true });
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(SHOT_PATH), { recursive: true });

  const forgeCliCandidates = [
    path.join(REPO_ROOT, 'ui', 'node_modules', '@electron-forge', 'cli', 'dist', 'electron-forge.js'),
    path.join(DESKTOP_DIR, 'node_modules', '@electron-forge', 'cli', 'dist', 'electron-forge.js'),
  ];
  const forgeCli = forgeCliCandidates.find((p) => fs.existsSync(p));
  if (!forgeCli) {
    throw new Error(`electron-forge.js not found in: ${forgeCliCandidates.join(', ')}`);
  }

  console.log('[smoke-stock] Preparing @aaif/goose-acp-client and i18n...');
  execFileSync('cmd.exe', ['/d', '/s', '/c', 'pnpm run build-goose-acp-client && pnpm run i18n:compile'], {
    cwd: DESKTOP_DIR,
    stdio: 'inherit',
  });

  const debugPort = '9225';
  const env = {
    ...process.env,
    ELECTRON_IS_DEV: '1',
    NODE_ENV: 'development',
    GOOSE_BINARY: 'C:\\Users\\user\\.local\\bin\\goose.exe',
    GOOSE_PATH_ROOT: GOOSE_ROOT,
    GOOSE_DISABLE_KEYRING: '1',
    ENABLE_PLAYWRIGHT: 'true',
    PLAYWRIGHT_DEBUG_PORT: debugPort,
  };

  console.log('[smoke-stock] Launching stock Goose Desktop via Electron Forge...');
  const appProc = spawn(
    process.execPath,
    [forgeCli, 'start', '--', `--user-data-dir=${USER_DATA_DIR}`],
    {
      cwd: DESKTOP_DIR,
      env,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  const logs = [];
  appProc.stdout.on('data', (chunk) => logs.push(chunk.toString()));
  appProc.stderr.on('data', (chunk) => logs.push(chunk.toString()));

  let browser = null;
  try {
    for (let attempt = 1; attempt <= 240; attempt += 1) {
      if (appProc.exitCode !== null) {
        throw new Error(`Electron Forge exited early with code ${appProc.exitCode}:\n${logs.join('')}`);
      }
      try {
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
    if (!browser) {
      throw new Error(`Timed out connecting to Electron CDP on port ${debugPort}:\n${logs.join('')}`);
    }

    let page = null;
    for (let attempt = 1; attempt <= 120; attempt += 1) {
      page = browser.contexts().flatMap((c) => c.pages())[0] ?? null;
      if (page) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!page) {
      throw new Error('No Electron BrowserWindow page found');
    }

    await page.waitForLoadState('domcontentloaded');
    await page.waitForFunction(
      () => {
        const root = document.getElementById('root');
        if (!root || root.children.length === 0) return false;
        const txt = (root.textContent || '').trim();
        return txt.length > 0 && txt !== 'Loading...';
      },
      { timeout: 30000 },
    );

    // Wait a moment for theme/UI animations to settle
    await new Promise((r) => setTimeout(r, 800));

    const acpInfo = await page.evaluate(async () => {
      const api = window.electron;
      if (!api || typeof api.getAcpConnectionInfo !== 'function') return null;
      return api.getAcpConnectionInfo();
    });
    if (!acpInfo || !acpInfo.acpUrl) {
      throw new Error(`Expected active ACP connection info from Goose Desktop, got: ${JSON.stringify(acpInfo)}`);
    }

    await page.screenshot({ path: SHOT_PATH });
    console.log('[smoke-stock] ACP connected:', JSON.stringify({ isManagedBackend: acpInfo.isManagedBackend, hasUrl: Boolean(acpInfo.acpUrl) }));
    console.log('[smoke-stock] Screenshot saved:', SHOT_PATH);
  } finally {
    if (browser) {
      await browser.close().catch(() => undefined);
    }
    killProcessTree(appProc.pid);
    await new Promise((r) => setTimeout(r, 800));

    // Also make sure any stray electron/goose spawned under USER_DATA_DIR or port is gone
    const remainingGoose = countGooseProcesses();
    if (remainingGoose > 0) {
      try {
        execFileSync('taskkill', ['/F', '/IM', 'goose.exe'], { stdio: 'ignore' });
      } catch {
        // ignore
      }
    }

    fs.rmSync(TMP_ROOT, { recursive: true, force: true });

    const afterBlockGoose = snapshotTree(path.join(process.env.APPDATA || '', 'Block', 'goose'));
    const afterAppDataGoose = snapshotTree(path.join(process.env.APPDATA || '', 'Goose'));
    const afterConfigGoose = snapshotTree(path.join(os.homedir(), '.config', 'goose'));

    if (JSON.stringify(beforeBlockGoose) !== JSON.stringify(afterBlockGoose)) {
      throw new Error('User %APPDATA%\\Block\\goose was modified during stock smoke run!');
    }
    if (JSON.stringify(beforeConfigGoose) !== JSON.stringify(afterConfigGoose)) {
      throw new Error('User ~/.config/goose was modified during stock smoke run!');
    }
    console.log('[smoke-stock] AppData\\Goose unchanged:', JSON.stringify(beforeAppDataGoose) === JSON.stringify(afterAppDataGoose));
    console.log('[smoke-stock] Remaining goose.exe processes:', countGooseProcesses());
  }
}

main().catch((err) => {
  console.error('[smoke-stock] FAILED:', err);
  process.exit(1);
});
