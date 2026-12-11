// S17 probe: which windows/processes hold idle memory. Usage: node scripts/probe-s17-memory.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { _electron as electron } from '../ui/node_modules/@playwright/test/index.mjs';
const require = createRequire(import.meta.url);
const REPO = path.resolve(import.meta.dirname, '..');
const tmp = path.join(REPO, '.tmp-probe-mem', `run-${Date.now()}`);
fs.mkdirSync(tmp, { recursive: true });
const env = { ...process.env, GOOSE_PATH_ROOT: path.join(tmp, 'root'), GOOSE_DISABLE_KEYRING: '1', QODER_USER_DATA_DIR: path.join(tmp, 'ud'), QODER_E2E: '1', GOOSE_BINARY: process.env.GOOSE_BINARY || path.join(os.homedir(), '.local', 'bin', 'goose.exe') };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ executablePath: require(path.join(REPO, 'ui', 'node_modules', 'electron')), args: [path.join(REPO, 'ui', 'desktop'), `--user-data-dir=${path.join(tmp, 'ud')}`], env });
const page = await app.firstWindow();
await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ timeout: 30000 });
await new Promise((r) => setTimeout(r, Number(process.env.IDLE_MS || 15000)));
const info = await app.evaluate(({ app, BrowserWindow, webContents }) => {
  const m = app.getAppMetrics();
  const wins = BrowserWindow.getAllWindows().map((w) => ({ id: w.id, visible: w.isVisible(), url: w.webContents.getURL().slice(0, 120), pid: w.webContents.getOSProcessId(), b: w.getBounds() }));
  const wcs = webContents.getAllWebContents().map((c) => ({ id: c.id, type: c.getType(), url: c.getURL().slice(0, 120), pid: c.getOSProcessId() }));
  return { metrics: m.map((x) => ({ pid: x.pid, type: x.type, mb: Math.round(x.memory.workingSetSize / 1024), priv: Math.round((x.memory.privateBytes ?? 0) / 1024) })), wins, wcs };
});
console.log(JSON.stringify(info, null, 1));
const heap = await page.evaluate(() => ({ used: Math.round(performance.memory.usedJSHeapSize / 1048576), total: Math.round(performance.memory.totalJSHeapSize / 1048576) }));
console.log('main renderer JS heap MB', JSON.stringify(heap));
await app.close();
fs.rmSync(path.join(REPO, '.tmp-probe-mem'), { recursive: true, force: true });
