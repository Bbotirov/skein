// Renders docs/S17-AUDIT-RAW.json as a summary table and saves docs/shots/S17-07-dead-buttons-final.png.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const REPO = path.resolve(import.meta.dirname, '..');
const require = createRequire(path.join(REPO, 'ui', 'desktop', 'package.json'));
const { chromium } = require('playwright');
const rows = JSON.parse(fs.readFileSync(path.join(REPO, 'docs', 'S17-AUDIT-RAW.json'), 'utf8')).filter((r) => r.outcome);
const cols = ['works', 'already-active', 'disabled', 'skipped-destructive', 'unstable', 'NO-EFFECT', 'click-error'];
const by = new Map();
for (const r of rows) {
  const s = r.screen.startsWith('Settings') ? 'Settings (all pages)' : r.screen;
  if (!by.has(s)) by.set(s, Object.fromEntries(cols.map((c) => [c, 0])));
  by.get(s)[r.outcome] += 1;
}
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const total = Object.fromEntries(cols.map((c) => [c, rows.filter((r) => r.outcome === c).length]));
const tr = (name, v, cls = '') => `<tr class="${cls}"><td>${esc(name)}</td><td>${cols.reduce((a, c) => a + v[c], 0)}</td>${cols.map((c) => `<td class="${v[c] && (c === 'NO-EFFECT' || c === 'click-error') ? 'bad' : ''}">${v[c] || '·'}</td>`).join('')}</tr>`;
const html = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#1b1d21;color:#e8eaed;font:14px/1.4 "Segoe UI",sans-serif;padding:28px}
h1{font-size:22px;margin:0 0 4px}p{color:#9aa0a6;margin:0 0 18px}
table{border-collapse:collapse;width:100%}th,td{padding:6px 10px;border-bottom:1px solid #2c3036;text-align:right}
th:first-child,td:first-child{text-align:left}th{color:#9aa0a6;font-weight:500}
tr.total td{font-weight:700;border-top:2px solid #73cd94}.bad{color:#ff8a80;font-weight:700}
.ok{color:#73cd94}</style>
<h1>Skein — dead-button audit, final run</h1>
<p>${rows.length} controls on ${by.size} screens · <span class="ok">NO-EFFECT ${total['NO-EFFECT']} · click errors ${total['click-error']}</span></p>
<table><tr><th>Screen</th><th>Controls</th>${cols.map((c) => `<th>${c}</th>`).join('')}</tr>
${[...by].map(([k, v]) => tr(k, v)).join('')}${tr('Total', total, 'total')}</table>`;
// The system Edge: no extra browser download for one screenshot.
const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1180, height: 760 } });
await page.setContent(html);
const out = path.join(REPO, 'docs', 'shots', 'S17-07-dead-buttons-final.png');
await page.screenshot({ path: out, fullPage: true });
await browser.close();
console.log(out);
