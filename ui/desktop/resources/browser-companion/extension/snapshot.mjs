// Pure AX + Frame Tree + Shadow DOM snapshot normalization, generation refs, and diffing.
// No chrome.* dependencies so unit tests run cleanly in Node/Vitest.

import { isSecretField, redactSensitiveValue } from './policyEngine.mjs';

export const DEFAULT_SNAPSHOT_LIMIT = 250;

const DECORATIVE_ROLES = new Set(['none', 'presentation', 'generic', 'InlineTextBox', 'LineBreak', 'LayoutTable', 'LayoutTableRow', 'LayoutTableCell']);
const GEN_REF_RE = /^@?d(\d+)_f([a-zA-Z0-9-]+)_n(\d+)$/;
const LEGACY_REF_RE = /^@?e(\d+)$/;

/**
 * Formats a generation-scoped element ref that never collides across document generations or frames.
 */
export function formatRef(docGen, frameKey = '0', nodeSeq = 1) {
  return `d${Number(docGen) || 1}_f${String(frameKey || '0').replace(/[^a-zA-Z0-9-]/g, '')}_n${Number(nodeSeq) || 1}`;
}

/**
 * Parses either a v2 generation ref (`d1_f0_n42`) or legacy v1 ref (`e42`).
 */
export function parseRef(rawRef) {
  const clean = String(rawRef || '').trim();
  const genMatch = GEN_REF_RE.exec(clean);
  if (genMatch) {
    return {
      kind: 'v2',
      ref: `d${genMatch[1]}_f${genMatch[2]}_n${genMatch[3]}`,
      docGen: Number(genMatch[1]),
      frameKey: genMatch[2],
      nodeSeq: Number(genMatch[3]),
    };
  }
  const legacyMatch = LEGACY_REF_RE.exec(clean);
  if (legacyMatch) {
    return {
      kind: 'v1',
      ref: `e${legacyMatch[1]}`,
      docGen: null,
      frameKey: null,
      nodeSeq: Number(legacyMatch[1]),
    };
  }
  return null;
}

/**
 * Tracks monotonically increasing refs per document generation.
 * Retired refs are NEVER reassigned to another element, and unrelated DOM mutations
 * elsewhere on the page do NOT invalidate existing refs.
 */
export function createRefRegistry({ docGen = 1, frameKey = '0' } = {}) {
  let currentDocGen = Number(docGen) || 1;
  let seq = 0;
  const byRef = new Map();
  const retired = new Set();

  return {
    get docGen() {
      return currentDocGen;
    },
    advanceDocument() {
      currentDocGen += 1;
      byRef.clear();
      return currentDocGen;
    },
    issue(key) {
      for (const [ref, entry] of byRef) {
        if (entry.key === key && entry.docGen === currentDocGen) return ref;
      }
      seq += 1;
      const ref = formatRef(currentDocGen, frameKey, seq);
      byRef.set(ref, { key, docGen: currentDocGen, frameKey: String(frameKey) });
      return ref;
    },
    retire(ref) {
      const parsed = parseRef(ref);
      if (!parsed) return;
      byRef.delete(parsed.ref);
      retired.add(parsed.ref);
    },
    validate(rawRef, { frame = String(frameKey) } = {}) {
      const parsed = parseRef(rawRef);
      if (!parsed) return { ok: false, reason: 'invalid' };
      if (retired.has(parsed.ref)) return { ok: false, reason: 'retired' };
      if (parsed.kind === 'v2' && parsed.docGen !== currentDocGen) {
        return { ok: false, reason: 'document-changed' };
      }
      if (parsed.kind === 'v2' && parsed.frameKey !== String(frame)) {
        return { ok: false, reason: 'frame-changed' };
      }
      const entry = byRef.get(parsed.ref);
      if (!entry) return { ok: false, reason: 'missing' };
      return { ok: true, entry };
    },
  };
}

/**
 * Extracts explicit frame identity entries distinguishing chromeFrameId, cdpFrameId, and executionContextId.
 */
export function normalizeFrameTree(cdpFrameTree, { frameContexts = [], inaccessibleFrameIds = [] } = {}) {
  const frames = [];
  const inaccessibleFrames = [];
  const inaccessibleSet = new Set((inaccessibleFrameIds || []).map(String));
  const ctxByCdpId = new Map();
  for (const ctx of Array.isArray(frameContexts) ? frameContexts : []) {
    if (ctx?.cdpFrameId) ctxByCdpId.set(String(ctx.cdpFrameId), ctx);
  }

  function walk(node, depth = 0) {
    if (!node?.frame) return;
    const f = node.frame;
    const cdpFrameId = String(f.id || '');
    const ctx = ctxByCdpId.get(cdpFrameId) || {};
    const entry = {
      cdpFrameId,
      chromeFrameId: Number.isInteger(ctx.chromeFrameId) ? ctx.chromeFrameId : depth === 0 ? 0 : null,
      executionContextId: Number.isInteger(ctx.executionContextId) ? ctx.executionContextId : null,
      url: String(f.url || ''),
      origin: String(f.securityOrigin || ''),
      depth,
      accessible: !inaccessibleSet.has(cdpFrameId) && ctx.accessible !== false,
    };
    frames.push(entry);
    if (!entry.accessible) {
      inaccessibleFrames.push({
        cdpFrameId: entry.cdpFrameId,
        chromeFrameId: entry.chromeFrameId,
        origin: entry.origin,
        reason: 'cross-origin-or-sandboxed',
      });
    }
    for (const child of Array.isArray(node.childFrames) ? node.childFrames : []) {
      walk(child, depth + 1);
    }
  }

  walk(cdpFrameTree?.frameTree || cdpFrameTree, 0);
  return { frames, inaccessibleFrames };
}

function axValue(prop) {
  if (prop === undefined || prop === null) return '';
  if (typeof prop === 'object' && 'value' in prop) return prop.value;
  return prop;
}

function axProp(node, name) {
  const hit = (node?.properties || []).find((p) => p?.name === name);
  return hit ? axValue(hit.value) : undefined;
}

/**
 * Normalizes CDP Accessibility.getFullAXTree nodes into compact, redacted v2 snapshot nodes.
 * - Skips ignored, hidden, and decorative nodes.
 * - Coalesces adjacent StaticText runs.
 * - Enforces maxNodes (default 250) and always returns totalCount & truncated.
 */
export function normalizeAxNodes(axNodes = [], {
  docGen = 1,
  frameKey = '0',
  maxNodes = DEFAULT_SNAPSHOT_LIMIT,
  includeBbox = false,
} = {}) {
  const limit = Math.max(1, Math.min(Number(maxNodes) || DEFAULT_SNAPSHOT_LIMIT, 1000));
  const cleaned = [];
  let pendingText = null;
  let seq = 0;

  const flushText = () => {
    if (!pendingText) return;
    cleaned.push(pendingText);
    pendingText = null;
  };

  for (const node of Array.isArray(axNodes) ? axNodes : []) {
    if (!node || node.ignored) continue;
    const role = String(axValue(node.role) || '').trim();
    if (!role || DECORATIVE_ROLES.has(role)) continue;
    const hidden = axProp(node, 'hidden');
    if (hidden === true) continue;
    const name = String(axValue(node.name) || '').trim().replace(/\s+/g, ' ');
    const rawVal = axValue(node.value);
    const valueStr = rawVal === undefined || rawVal === null ? '' : String(rawVal);

    if (role === 'StaticText' || role === 'text') {
      if (!name) continue;
      if (pendingText && pendingText.frameId === frameKey) {
        pendingText.name = `${pendingText.name} ${name}`.replace(/\s+/g, ' ').trim();
      } else {
        flushText();
        seq += 1;
        pendingText = {
          ref: formatRef(docGen, frameKey, seq),
          role: 'text',
          name,
          frameId: frameKey,
        };
      }
      continue;
    }

    flushText();
    const isPassword = axProp(node, 'password') === true || isSecretField({ label: name, role, type: axProp(node, 'inputType') });
    const safeValue = valueStr ? redactSensitiveValue({ passwordField: isPassword, label: name }, valueStr) : '';

    seq += 1;
    const item = {
      ref: formatRef(docGen, frameKey, seq),
      role,
      name: name.slice(0, 200),
      frameId: frameKey,
    };
    if (safeValue) item.value = safeValue.slice(0, 200);
    const checked = axProp(node, 'checked');
    if (checked !== undefined && checked !== false) item.checked = checked === true || checked === 'true';
    const expanded = axProp(node, 'expanded');
    if (expanded !== undefined) item.expanded = Boolean(expanded);
    const selected = axProp(node, 'selected');
    if (selected === true) item.selected = true;
    const disabled = axProp(node, 'disabled');
    if (disabled === true) item.disabled = true;
    if (includeBbox && node.bbox) {
      item.bbox = {
        x: Math.round(Number(node.bbox.x) || 0),
        y: Math.round(Number(node.bbox.y) || 0),
        width: Math.round(Number(node.bbox.width) || 0),
        height: Math.round(Number(node.bbox.height) || 0),
      };
    }
    cleaned.push(item);
  }
  flushText();

  const totalCount = cleaned.length;
  const truncated = totalCount > limit;
  const nodes = truncated ? cleaned.slice(0, limit) : cleaned;
  return { nodes, totalCount, truncated };
}

function nodeSignature(n) {
  return JSON.stringify([n.role, n.name, n.value ?? '', Boolean(n.checked), n.expanded ?? null, Boolean(n.selected), Boolean(n.disabled)]);
}

/**
 * Computes added/removed/changed diff between two snapshots of the same document.
 * When the base is missing or documentId changed, returns a full snapshot with resetReason.
 */
export function diffSnapshots(prev, next) {
  if (!prev || !Array.isArray(prev.nodes)) {
    return {
      diff: false,
      resetReason: 'no-previous-snapshot',
      snapshotVersion: next.snapshotVersion,
      documentId: next.documentId,
      nodes: next.nodes,
      totalCount: next.totalCount,
      truncated: next.truncated,
    };
  }
  if (prev.documentId && next.documentId && prev.documentId !== next.documentId) {
    return {
      diff: false,
      resetReason: 'document-changed',
      snapshotVersion: next.snapshotVersion,
      documentId: next.documentId,
      nodes: next.nodes,
      totalCount: next.totalCount,
      truncated: next.truncated,
    };
  }
  const prevByRef = new Map(prev.nodes.map((n) => [n.ref, n]));
  const nextByRef = new Map(next.nodes.map((n) => [n.ref, n]));
  const added = [];
  const removed = [];
  const changed = [];

  for (const [ref, node] of nextByRef) {
    const old = prevByRef.get(ref);
    if (!old) added.push(node);
    else if (nodeSignature(old) !== nodeSignature(node)) changed.push(node);
  }
  for (const [ref, old] of prevByRef) {
    if (!nextByRef.has(ref)) removed.push(ref);
  }

  return {
    diff: true,
    snapshotVersion: next.snapshotVersion,
    documentId: next.documentId,
    added,
    removed,
    changed,
    totalCount: next.totalCount,
    truncated: next.truncated,
  };
}
