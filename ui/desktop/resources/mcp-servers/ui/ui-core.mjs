// Core logic for the local stdio MCP server `ui`:
// creates and updates interactive HTML artifacts + persistent JSON state in <workspace>/.skein-ui/.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const UI_ARTIFACT_DIR = '.skein-ui';
export const MAX_HTML_BYTES = 512 * 1024;
export const MAX_STATE_BYTES = 128 * 1024;
export const UI_MARKER_PREFIX = 'SKEIN_UI_ARTIFACT:';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const SAFE_PLUGIN_TOOL_RE = /^plugin-[a-z0-9-]+__[a-zA-Z0-9_.-]+$/;
const BUILTIN_UI_TOOLS = new Set(['ui_save_state', 'ui_get_state', 'ui_update_artifact']);

export function sanitizeArtifactId(raw) {
  const s = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (s && SAFE_ID_RE.test(s)) return s;
  return `ui-${crypto.randomUUID().slice(0, 8)}`;
}

export function filterAllowedTools(rawList) {
  if (!Array.isArray(rawList)) return ['ui_save_state', 'ui_get_state'];
  const out = new Set(['ui_save_state', 'ui_get_state']);
  for (const item of rawList) {
    if (typeof item !== 'string') continue;
    const t = item.trim();
    if (!t) continue;
    if (BUILTIN_UI_TOOLS.has(t) || SAFE_PLUGIN_TOOL_RE.test(t)) {
      out.add(t);
    }
  }
  return [...out];
}

function insideRoot(rootDir, targetPath) {
  const absRoot = path.resolve(rootDir);
  const absTarget = path.resolve(targetPath);
  const rel = path.relative(absRoot, absTarget);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error(`Path escapes artifact root: ${targetPath}`);
  }
  return absTarget;
}

export function artifactPaths(workspaceDir, id) {
  const safeId = sanitizeArtifactId(id);
  const baseDir = path.resolve(workspaceDir, UI_ARTIFACT_DIR);
  const htmlPath = insideRoot(baseDir, path.join(baseDir, `${safeId}.html`));
  const statePath = insideRoot(baseDir, path.join(baseDir, `${safeId}.state.json`));
  return { safeId, baseDir, htmlPath, statePath };
}

function writeAtomicUtf8(targetPath, content) {
  const tmp = `${targetPath}.${crypto.randomUUID().slice(0, 6)}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, targetPath);
}

export function readArtifactStateFile(statePath) {
  if (!fs.existsSync(statePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(statePath, 'utf8'));
  } catch {
    return null;
  }
}

export function createUiArtifact(args, { baseDir }) {
  const workspaceDir = path.resolve(baseDir || process.cwd());
  const html = String(args?.html ?? '');
  if (!html.trim()) throw new Error('html is required.');
  if (Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) {
    throw new Error(`html exceeds ${MAX_HTML_BYTES} bytes.`);
  }

  const statePayload = args?.initialState !== undefined ? args.initialState : {};
  const stateBytes = Buffer.byteLength(JSON.stringify(statePayload ?? null), 'utf8');
  if (stateBytes > MAX_STATE_BYTES) {
    throw new Error(`initialState exceeds ${MAX_STATE_BYTES} bytes.`);
  }

  const { safeId, baseDir: uiDir, htmlPath, statePath } = artifactPaths(workspaceDir, args?.id);
  fs.mkdirSync(uiDir, { recursive: true });

  const title = String(args?.title ?? safeId).trim() || safeId;
  const allowedTools = filterAllowedTools(args?.allowedTools);
  const record = {
    id: safeId,
    title,
    htmlPath,
    state: statePayload,
    allowedTools,
    updatedAt: new Date().toISOString(),
  };

  writeAtomicUtf8(htmlPath, html);
  writeAtomicUtf8(statePath, `${JSON.stringify(record, null, 2)}\n`);

  const meta = { id: safeId, title, path: htmlPath, statePath, allowedTools };
  return {
    ...meta,
    text: `${UI_MARKER_PREFIX}${JSON.stringify(meta)}\nInteractive UI artifact "${title}" saved at ${htmlPath}`,
  };
}

export function updateUiArtifact(args, { baseDir }) {
  const workspaceDir = path.resolve(baseDir || process.cwd());
  if (!args?.id || typeof args.id !== 'string') throw new Error('id is required.');
  const { safeId, baseDir: uiDir, htmlPath, statePath } = artifactPaths(workspaceDir, args.id);
  if (!fs.existsSync(htmlPath) && !fs.existsSync(statePath)) {
    throw new Error(`Artifact "${safeId}" not found.`);
  }
  fs.mkdirSync(uiDir, { recursive: true });

  const existing = readArtifactStateFile(statePath) ?? {
    id: safeId,
    title: safeId,
    htmlPath,
    state: {},
    allowedTools: ['ui_save_state', 'ui_get_state'],
  };

  let nextHtml;
  if (typeof args.html === 'string') {
    if (!args.html.trim()) throw new Error('html cannot be empty.');
    if (Buffer.byteLength(args.html, 'utf8') > MAX_HTML_BYTES) {
      throw new Error(`html exceeds ${MAX_HTML_BYTES} bytes.`);
    }
    nextHtml = args.html;
  }

  const nextState = args.state !== undefined ? args.state : existing.state;
  if (Buffer.byteLength(JSON.stringify(nextState ?? null), 'utf8') > MAX_STATE_BYTES) {
    throw new Error(`state exceeds ${MAX_STATE_BYTES} bytes.`);
  }

  const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : existing.title || safeId;
  const allowedTools = args.allowedTools !== undefined ? filterAllowedTools(args.allowedTools) : existing.allowedTools ?? ['ui_save_state', 'ui_get_state'];

  if (nextHtml !== undefined) writeAtomicUtf8(htmlPath, nextHtml);
  const record = {
    id: safeId,
    title,
    htmlPath,
    state: nextState,
    allowedTools,
    updatedAt: new Date().toISOString(),
  };
  writeAtomicUtf8(statePath, `${JSON.stringify(record, null, 2)}\n`);

  const meta = { id: safeId, title, path: htmlPath, statePath, allowedTools };
  return {
    ...meta,
    state: nextState,
    text: `${UI_MARKER_PREFIX}${JSON.stringify(meta)}\nUpdated interactive UI artifact "${title}" at ${htmlPath}`,
  };
}

export function saveUiState(args, { baseDir }) {
  const workspaceDir = path.resolve(baseDir || process.cwd());
  if (!args?.id || typeof args.id !== 'string') throw new Error('id is required.');
  const { safeId, htmlPath, statePath } = artifactPaths(workspaceDir, args.id);
  if (!fs.existsSync(statePath) && !fs.existsSync(htmlPath)) {
    throw new Error(`Artifact "${safeId}" not found.`);
  }
  const state = args?.state !== undefined ? args.state : {};
  if (Buffer.byteLength(JSON.stringify(state ?? null), 'utf8') > MAX_STATE_BYTES) {
    throw new Error(`state exceeds ${MAX_STATE_BYTES} bytes.`);
  }
  const existing = readArtifactStateFile(statePath) ?? {
    id: safeId,
    title: safeId,
    htmlPath,
    allowedTools: ['ui_save_state', 'ui_get_state'],
  };
  const record = {
    ...existing,
    id: safeId,
    htmlPath,
    state,
    updatedAt: new Date().toISOString(),
  };
  writeAtomicUtf8(statePath, `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

export function getUiState(args, { baseDir }) {
  const workspaceDir = path.resolve(baseDir || process.cwd());
  if (!args?.id || typeof args.id !== 'string') throw new Error('id is required.');
  const { safeId, statePath } = artifactPaths(workspaceDir, args.id);
  const existing = readArtifactStateFile(statePath);
  if (!existing) throw new Error(`State for artifact "${safeId}" not found.`);
  return existing;
}
