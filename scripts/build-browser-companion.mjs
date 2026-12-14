// S23: build the Skein Browser Connector extension (plain MV3 JS, no bundler).
// Usage: node scripts/build-browser-companion.mjs
import fs from 'node:fs';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');
const ROOT = path.join(REPO, 'ui', 'desktop', 'resources', 'browser-companion');
const SRC = path.join(ROOT, 'extension');
const DIST = path.join(ROOT, 'dist');

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dst);
    else fs.copyFileSync(src, dst);
  }
}

const manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
if (manifest.manifest_version !== 3) throw new Error('manifest must be MV3');
if (!manifest.key) throw new Error('manifest.key is required for a stable extension id');
const manifestText = JSON.stringify(manifest);
if (manifestText.includes('__MSG_') && !manifest.default_locale) {
  throw new Error('manifest.default_locale is required when using __MSG_ placeholders');
}
if (!fs.existsSync(path.join(SRC, manifest.background?.service_worker || ''))) {
  throw new Error('background service worker is missing');
}
for (const locale of ['en', 'ru']) {
  JSON.parse(fs.readFileSync(path.join(SRC, '_locales', locale, 'messages.json'), 'utf8'));
}
for (const script of manifest.content_scripts || []) {
  for (const file of script.js || []) {
    if (!fs.existsSync(path.join(SRC, file))) throw new Error(`missing content script: ${file}`);
  }
}

fs.rmSync(DIST, { recursive: true, force: true });
copyDir(SRC, DIST);
fs.writeFileSync(
  path.join(DIST, 'BUILD.json'),
  `${JSON.stringify({ name: manifest.name, version: manifest.version, builtAt: new Date().toISOString(), files: fs.readdirSync(DIST).length }, null, 2)}\n`,
  'utf8',
);
console.log(`[browser-companion] built ${path.relative(REPO, DIST)} (manifest ${manifest.version})`);
