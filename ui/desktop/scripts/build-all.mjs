import { build } from 'vite';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const desktopDir = path.resolve(__dirname, '..');

const nodeBuiltins = new Set([
  ...builtinModules,
  ...builtinModules.map((m) => `node:${m}`),
]);

// docs-reader MCP has its own package.json (pdf-parse + mammoth): install at build time so the
// app never needs the network at runtime.
function ensureDocsReaderDeps() {
  const dir = path.join(desktopDir, 'resources', 'mcp-servers', 'docs-reader');
  const ready = ['pdf-parse', 'mammoth'].every((dep) =>
    fs.existsSync(path.join(dir, 'node_modules', dep, 'package.json')),
  );
  if (ready) return;
  console.log('[build-all] Installing docs-reader MCP dependencies (npm ci)');
  // A private cache keeps the build independent of the state of the user's global npm cache.
  const cache = path.join(desktopDir, 'node_modules', '.cache', 'docs-reader-npm');
  execFileSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund', '--cache', cache], {
    cwd: dir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
}

async function buildAll() {
  ensureDocsReaderDeps();
  const outBuildDir = path.join(desktopDir, '.vite', 'build');
  const outRendererDir = path.join(desktopDir, '.vite', 'renderer', 'main_window');

  console.log('[build-all] Building main process -> .vite/build/main.cjs');
  await build({
    configFile: false,
    root: desktopDir,
    define: {
      'process.env.GITHUB_OWNER': JSON.stringify(process.env.GITHUB_OWNER || 'aaif-goose'),
      'process.env.GITHUB_REPO': JSON.stringify(process.env.GITHUB_REPO || 'goose'),
      'process.env.GOOSE_BUNDLE_NAME': JSON.stringify(process.env.GOOSE_BUNDLE_NAME || 'Goose'),
      MAIN_WINDOW_VITE_DEV_SERVER_URL: 'undefined',
      MAIN_WINDOW_VITE_NAME: JSON.stringify('main_window'),
    },
    build: {
      outDir: outBuildDir,
      emptyOutDir: true,
      ssr: true,
      rollupOptions: {
        input: path.join(desktopDir, 'src', 'main.ts'),
        output: {
          format: 'cjs',
          entryFileNames: 'main.cjs',
        },
        external: (id) =>
          id === 'electron' ||
          id.startsWith('electron/') ||
          id === 'electron-squirrel-startup' ||
          id === 'node-pty' ||
          nodeBuiltins.has(id),
      },
    },
  });

  console.log('[build-all] Building preload -> .vite/build/preload.js');
  await build({
    configFile: path.join(desktopDir, 'vite.preload.config.mts'),
    root: desktopDir,
    build: {
      emptyOutDir: false,
    },
  });

  console.log('[build-all] Building renderer -> .vite/renderer/main_window');
  await build({
    configFile: path.join(desktopDir, 'vite.renderer.config.mts'),
    root: desktopDir,
    base: './',
    build: {
      outDir: outRendererDir,
      emptyOutDir: true,
    },
  });

  console.log('[build-all] Done.');
}

buildAll().catch((err) => {
  console.error('[build-all] Failed:', err);
  process.exit(1);
});
