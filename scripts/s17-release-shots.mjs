// S17: release cards rendered from real files, never typed-in numbers.
// S17-06-perf.png      — budgets and per-run idle metrics from docs/S17-SMOKE-INSTALLED.json
// S17-08-checksums.png — SHA256SUMS.txt next to the release files, re-hashed here and compared.
// Usage (repo root): node scripts/s17-release-shots.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const REPO = path.resolve(import.meta.dirname, '..');
const DESKTOP = path.join(REPO, 'ui', 'desktop');
const require = createRequire(path.join(DESKTOP, 'package.json'));
const { chromium } = require('playwright');
const RELEASE = path.join(DESKTOP, 'out', 'release');
const SHOTS = path.join(REPO, 'docs', 'shots');
const smoke = JSON.parse(fs.readFileSync(path.join(REPO, 'docs', 'S17-SMOKE-INSTALLED.json'), 'utf8'));

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

const css = `
  * { box-sizing: border-box; margin: 0; }
  body { background: #1b1c1e; color: #e6e4df; font: 15px/1.45 "Segoe UI", system-ui, sans-serif; padding: 36px 40px; width: 1120px; }
  h1 { font-size: 26px; font-weight: 650; letter-spacing: -0.01em; }
  .sub { color: #9a978f; margin: 4px 0 24px; }
  .tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-bottom: 24px; }
  .tile { background: #242528; border: 1px solid #303135; border-radius: 10px; padding: 16px 18px; }
  .tile .k { color: #9a978f; font-size: 13px; }
  .tile .v { font-size: 30px; font-weight: 650; margin-top: 2px; font-variant-numeric: tabular-nums; }
  .tile .b { font-size: 13px; margin-top: 2px; }
  .ok { color: #9fc27a; } .bad { color: #e0806b; }
  table { width: 100%; border-collapse: collapse; background: #242528; border: 1px solid #303135; border-radius: 10px; overflow: hidden; }
  th, td { text-align: left; padding: 9px 14px; border-bottom: 1px solid #303135; font-variant-numeric: tabular-nums; }
  th { color: #9a978f; font-weight: 500; font-size: 13px; }
  tr:last-child td { border-bottom: 0; }
  code, .mono { font-family: "Cascadia Mono", Consolas, monospace; font-size: 13px; }
  .foot { color: #7d7a73; font-size: 12.5px; margin-top: 16px; }
`;

// Falls back to an already installed Playwright Chromium when this playwright version's headless shell is missing.
function installedChromium() {
  const root = path.join(process.env.LOCALAPPDATA, 'ms-playwright');
  const dirs = fs.readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort((x, y) => Number(y.split('-')[1]) - Number(x.split('-')[1]));
  for (const d of dirs) {
    for (const sub of ['chrome-win64', 'chrome-win']) {
      const exe = path.join(root, d, sub, 'chrome.exe');
      if (fs.existsSync(exe)) return exe;
    }
  }
  throw new Error('no installed Playwright Chromium found');
}

async function render(html, file) {
  const browser = await chromium.launch().catch(() => chromium.launch({ executablePath: installedChromium() }));
  const page = await browser.newPage({ viewport: { width: 1200, height: 1400 }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>${css}</style><body>${html}</body>`);
  const body = await page.locator('body').boundingBox();
  await page.screenshot({ path: path.join(SHOTS, file), clip: { x: 0, y: 0, width: Math.ceil(body.width), height: Math.ceil(body.height) } });
  await browser.close();
  console.log(`[shots] ${file}`);
}

const b = smoke.budgets;
const tile = (k, v, budget, ok) =>
  `<div class="tile"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div><div class="b ${ok ? 'ok' : 'bad'}">${ok ? 'в бюджете' : 'выше бюджета'} · ${esc(budget)}</div></div>`;
const runs = smoke.runs
  .map(
    (r) =>
      `<tr><td>${r.run}</td><td>${r.coldStartMs} мс</td><td>${r.idle.mainMB}</td><td>${r.idle.rendererMB}</td><td>${r.idle.mainRendererMB}</td><td>${r.idle.nodeHelpersMB ?? '—'}</td><td>${r.idle.gooseMB}</td><td>${r.idle.cpuPercentOfOneCore} %</td></tr>`,
  )
  .join('');
await render(
  `<h1>Skein ${esc(smoke.runs[0]?.appInfo?.version ?? '')} — установленная сборка</h1>
   <div class="sub">Smoke на этой машине: установка NSIS (${(smoke.installMs / 1000).toFixed(1)} с), ${smoke.runs.length} холодных запуска, простой 10 с после старта</div>
   <div class="tiles">
     ${tile('Холодный старт, максимум', `${(b.coldStartMs.max / 1000).toFixed(2)} с`, `< ${b.coldStartMs.budget / 1000} с`, b.coldStartMs.ok)}
     ${tile('Память в простое, main + renderer', `${b.idleMainRendererMB.max} МБ`, `< ${b.idleMainRendererMB.budget} МБ`, b.idleMainRendererMB.ok)}
     ${tile('CPU в простое, одно ядро', `${b.idleCpuPercent.max} %`, `< ${b.idleCpuPercent.budget} %`, b.idleCpuPercent.ok)}
   </div>
   <table><tr><th>Запуск</th><th>Старт</th><th>main, МБ</th><th>renderer, МБ</th><th>main + renderer</th><th>Node-помощники, МБ</th><th>goose.exe, МБ</th><th>CPU</th></tr>${runs}</table>
   <div class="foot">Память — рабочий набор процессов (Working Set). Node-помощники — Skein.exe в режиме Node для встроенных MCP-серверов и хуков, в бюджет main + renderer не входят. Скан ${smoke.keyLeakScan.files} файлов данных приложения: ключ в открытом виде найден ${smoke.keyLeakScan.leaks} раз.</div>`,
  'S17-06-perf.png',
);

const sums = fs.readFileSync(path.join(RELEASE, 'SHA256SUMS.txt'), 'utf8').trim().split(/\r?\n/);
const rows = sums
  .map((line) => {
    const [hash, name] = line.split(/\s+/);
    const file = path.join(RELEASE, name);
    const actual = sha256(file);
    const mb = (fs.statSync(file).size / 1048576).toFixed(1);
    const ok = actual === hash;
    return `<tr><td class="mono">${esc(name)}</td><td>${mb} МБ</td><td class="mono">${esc(actual)}</td><td class="${ok ? 'ok' : 'bad'}">${ok ? 'совпадает' : 'НЕ совпадает'}</td></tr>`;
  })
  .join('');
await render(
  `<h1>SHA256 релиза Skein</h1>
   <div class="sub"><code>ui/desktop/out/release/SHA256SUMS.txt</code> — суммы пересчитаны по файлам и сверены со списком</div>
   <table><tr><th>Файл</th><th>Размер</th><th>SHA256 (пересчитан)</th><th>Сверка</th></tr>${rows}</table>
   <div class="foot">Сборка без подписи кода: при первом запуске SmartScreen покажет «Windows защитила ваш компьютер» → «Подробнее» → «Выполнить в любом случае». Проверка в PowerShell: <code>Get-FileHash .\\&lt;файл&gt; -Algorithm SHA256</code>.</div>`,
  'S17-08-checksums.png',
);
