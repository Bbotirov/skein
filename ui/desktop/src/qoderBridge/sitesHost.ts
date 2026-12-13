import fs from 'node:fs';
import path from 'node:path';
import type { LocalSiteDescriptor } from '../shared/sites';

const IGNORED_DIRS = new Set(['node_modules', '.git', '.vite', 'dist', 'sites']);

export function sanitizeSiteSlug(rawName: string): string {
  const normalized = rawName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!normalized || normalized === '.' || normalized === '..') {
    throw new Error('Invalid site folder name');
  }
  if (!/^[a-z0-9][a-z0-9-_]{0,63}$/.test(normalized)) {
    throw new Error('Site name must start with a letter or digit and stay under 64 characters');
  }
  return normalized;
}

function isInsideRoot(realRoot: string, realTarget: string): boolean {
  const rel = path.relative(realRoot, realTarget);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function resolveRealRoot(workspacePath: string): string {
  if (!workspacePath || !fs.existsSync(workspacePath)) {
    throw new Error('Workspace path does not exist');
  }
  const realRoot = fs.realpathSync(workspacePath);
  if (!fs.statSync(realRoot).isDirectory()) {
    throw new Error('Workspace path is not a directory');
  }
  return realRoot;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildStarterSiteHtml(title: string): string {
  const safeTitle = escapeHtml(title);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="author" content="Bbotirov" />
  <title>${safeTitle}</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #111210;
      --surface: #1b1d19;
      --text: #f3f1ea;
      --muted: #a8a59b;
      --accent: #eab308;
      --border: #2e312b;
    }
    @media (prefers-color-scheme: light) {
      :root {
        --bg: #f8f7f3;
        --surface: #ffffff;
        --text: #1b1c18;
        --muted: #64675e;
        --accent: #b45309;
        --border: #e4e2d9;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      display: grid;
      place-items: center;
      padding: 32px 16px;
    }
    main {
      width: min(720px, 100%);
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 28px;
    }
    h1 { margin: 0 0 8px; font-size: 1.75rem; }
    p { margin: 0 0 20px; color: var(--muted); line-height: 1.5; }
    button {
      border: 1px solid var(--accent);
      background: transparent;
      color: var(--accent);
      border-radius: 8px;
      padding: 8px 14px;
      font-weight: 600;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <main>
    <h1>${safeTitle}</h1>
    <p>Local site scaffolded by Skein. Edit <code>index.html</code> directly or ask the agent to expand this page.</p>
    <button id="counter-btn" type="button">Clicks: 0</button>
  </main>
  <script>
    (function () {
      var count = 0;
      var btn = document.getElementById('counter-btn');
      if (btn) {
        btn.addEventListener('click', function () {
          count += 1;
          btn.textContent = 'Clicks: ' + count;
        });
      }
    })();
  </script>
</body>
</html>
`;
}

export function listLocalSites(workspacePath: string): LocalSiteDescriptor[] {
  if (!workspacePath || !fs.existsSync(workspacePath)) return [];
  let realRoot: string;
  try {
    realRoot = resolveRealRoot(workspacePath);
  } catch {
    return [];
  }

  const sites: LocalSiteDescriptor[] = [];
  const pushIfValid = (dirPath: string, slug: string, name: string, rootSite?: boolean) => {
    const indexPath = path.join(dirPath, 'index.html');
    if (!fs.existsSync(indexPath)) return;
    try {
      const realDir = fs.realpathSync(dirPath);
      const realIndex = fs.realpathSync(indexPath);
      if (!isInsideRoot(realRoot, realDir) || !isInsideRoot(realRoot, realIndex)) return;
      const st = fs.statSync(realIndex);
      if (!st.isFile()) return;
      sites.push({
        slug,
        name,
        dirPath: realDir,
        indexPath: realIndex,
        updatedAt: st.mtime.toISOString(),
        ...(rootSite ? { rootSite: true } : {}),
      });
    } catch {
      // Skip unreadable entries
    }
  };

  pushIfValid(realRoot, '_root', path.basename(realRoot) || 'root', true);

  const sitesDir = path.join(realRoot, 'sites');
  if (fs.existsSync(sitesDir)) {
    try {
      const realSitesDir = fs.realpathSync(sitesDir);
      if (isInsideRoot(realRoot, realSitesDir) && fs.statSync(realSitesDir).isDirectory()) {
        for (const entry of fs.readdirSync(realSitesDir, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          pushIfValid(path.join(realSitesDir, entry.name), entry.name, entry.name);
        }
      }
    } catch {
      // Ignore invalid sites dir
    }
  }

  try {
    for (const entry of fs.readdirSync(realRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || IGNORED_DIRS.has(entry.name)) continue;
      if (sites.some((s) => s.slug === entry.name)) continue;
      pushIfValid(path.join(realRoot, entry.name), entry.name, entry.name);
    }
  } catch {
    // Ignore top-level scan failures
  }

  return sites.sort((a, b) => a.name.localeCompare(b.name));
}

export function createLocalSite(workspacePath: string, rawName: string): LocalSiteDescriptor {
  const realRoot = resolveRealRoot(workspacePath);
  const trimmedName = rawName.trim();
  const slug = sanitizeSiteSlug(trimmedName);

  const sitesParent = path.join(realRoot, 'sites');
  fs.mkdirSync(sitesParent, { recursive: true });
  const realSitesParent = fs.realpathSync(sitesParent);
  if (!isInsideRoot(realRoot, realSitesParent)) {
    throw new Error('Sites folder escapes workspace boundary');
  }

  const targetDir = path.join(realSitesParent, slug);
  fs.mkdirSync(targetDir, { recursive: true });
  const realTargetDir = fs.realpathSync(targetDir);
  if (!isInsideRoot(realRoot, realTargetDir)) {
    throw new Error('Target site directory escapes workspace boundary');
  }

  const indexPath = path.join(realTargetDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    throw new Error(`Site "${slug}" already exists`);
  }

  const html = buildStarterSiteHtml(trimmedName || slug);
  fs.writeFileSync(indexPath, html, { encoding: 'utf8' });
  const realIndex = fs.realpathSync(indexPath);
  const st = fs.statSync(realIndex);

  return {
    slug,
    name: slug,
    dirPath: realTargetDir,
    indexPath: realIndex,
    updatedAt: st.mtime.toISOString(),
  };
}
