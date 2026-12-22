/**
 * Site search of the Browser Companion on the pages that used to break it:
 * a field swapped by the page on first input, a field behind a button in a shadow root, a page without a field.
 * Isolated Chromium profile, local pages only.
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(path.join(root, 'ui', 'desktop', 'package.json'))('playwright');
const dist = path.join(root, 'ui', 'desktop', 'resources', 'browser-companion', 'dist');
const QUERY = 'honey bee';

const PAGES = {
  '/form': '<form action="/found"><input type="search" name="q"></form>',
  '/swap': `<form action="/found"><input type="search" name="q"></form><script>
    const old = document.querySelector('input');
    old.addEventListener('input', () => setTimeout(() => {
      const live = old.cloneNode(); live.value = old.value; old.replaceWith(live); live.focus();
    }, 15), { once: true });</script>`,
  '/shadow': `<header><site-search></site-search></header><script>
    customElements.define('site-search', class extends HTMLElement {
      connectedCallback() {
        const shadow = this.attachShadow({ mode: 'open' });
        shadow.innerHTML = '<button type="button">Search</button><button type="button">Clear search</button>';
        shadow.querySelector('button').onclick = () => setTimeout(() => {
          shadow.innerHTML = '<form action="/found"><input type="search" name="q"></form>';
        }, 200);
      }
    });</script>`,
  '/none': '<button type="button">Search filter</button><input type="password"><p id="clicked">no</p><script>document.querySelector("button").onclick = () => { document.querySelector("#clicked").textContent = "yes"; };</script>',
};

const server = http.createServer((req, res) => {
  const body = PAGES[new URL(req.url, 'http://x').pathname] ?? '<h1>Found</h1>';
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><title>Page</title>${body}`);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-e2e-s32-'));
let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` | ${detail}`}`);
};

const context = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 15_000 }));
  const search = async (route) => {
    const page = await context.newPage();
    await page.goto(base + route);
    const result = await worker.evaluate(
      async ([url, query]) => {
        const tab = (await chrome.tabs.query({})).find((item) => item.url === url);
        return chrome.tabs.sendMessage(tab.id, { type: 'page/search_site', params: { query } });
      },
      [base + route, QUERY],
    );
    return { page, result };
  };
  for (const route of ['/form', '/swap', '/shadow']) {
    const { page, result } = await search(route);
    await page.waitForURL('**/found*', { timeout: 5_000 }).catch(() => {});
    const asked = new URL(page.url()).searchParams.get('q');
    check(`search on ${route} reaches the results with the whole query`, result.ok && asked === QUERY, `${page.url()} ${JSON.stringify(result)}`);
  }
  const { page, result } = await search('/none');
  check('page without a search field gives an error', !result.ok && /No search field/.test(result.error), JSON.stringify(result));
  check('an unrelated button is not clicked', (await page.textContent('#clicked')) === 'no', 'clicked');
} finally {
  await context.close();
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
console.log(failed ? `RESULT: FAIL (${failed})` : 'RESULT: PASS');
process.exit(failed ? 1 : 0);
