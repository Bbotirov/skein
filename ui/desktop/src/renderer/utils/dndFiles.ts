import {
  MAX_INLINE_IMAGE_DATA_URL_BYTES,
  MAX_INLINE_TEXT_CONTEXT_BYTES,
  extractDroppedPaths,
  isTextContextFile,
  mergeAttachmentsWithLimits,
  normalizePathForCompare,
  summarizeAttachmentSkips,
  type IncomingAttachmentCandidate,
  type MergeAttachmentsResult,
  type PathInspectionResult,
} from '../../shared/dnd';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read file as data URL'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(file);
  });
}

function resolveFilePath(file: unknown): string {
  if (typeof window !== 'undefined' && window.qoder?.dnd?.getPathForFile) {
    try {
      const resolved = window.qoder.dnd.getPathForFile(file);
      if (resolved) return resolved;
    } catch {
      // Fallback below
    }
  }
  if (file && typeof file === 'object' && 'path' in file) {
    const legacy = (file as { path?: unknown }).path;
    if (typeof legacy === 'string') return legacy;
  }
  return '';
}

export async function ingestDroppedOrPickedFiles(
  files: FileList | File[],
  opts: { byPath?: boolean } = {},
): Promise<MergeAttachmentsResult> {
  const fileArr = Array.from(files ?? []);
  if (fileArr.length === 0) {
    return {
      next: useSessionStore.getState().pendingComposerAttachments,
      added: [],
      skippedDuplicates: [],
      skippedOversize: [],
      skippedCountLimit: [],
      skippedTotalSize: [],
      skippedFolders: [],
    };
  }

  const pathsByIdx = fileArr.map((f) => resolveFilePath(f).trim());
  const nonEmptyPaths = pathsByIdx.filter(Boolean);
  const inspectedByNorm = new Map<string, PathInspectionResult>();

  if (nonEmptyPaths.length > 0 && typeof window !== 'undefined' && window.qoder?.dnd?.inspectPaths) {
    try {
      const inspected = await window.qoder.dnd.inspectPaths(nonEmptyPaths);
      for (const item of inspected) {
        inspectedByNorm.set(normalizePathForCompare(item.path), item);
        inspectedByNorm.set(normalizePathForCompare(item.resolvedPath), item);
      }
    } catch {
      // Proceed with browser File metadata if inspection fails
    }
  }

  const fileMap = new Map<string, File>();
  const candidates: IncomingAttachmentCandidate[] = fileArr.map((f, idx) => {
    const rawPath = pathsByIdx[idx];
    const inspected = rawPath ? inspectedByNorm.get(normalizePathForCompare(rawPath)) : undefined;
    const effectivePath = inspected?.resolvedPath || rawPath || undefined;
    const effectiveSize = f.size > 0 ? f.size : inspected?.isFile ? inspected.size : f.size;
    const id = `att-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
    fileMap.set(id, f);
    return {
      id,
      name: f.name || inspected?.name || 'file',
      path: effectivePath,
      size: effectiveSize,
      mimeType: f.type || undefined,
      isDirectory: inspected?.isDirectory ?? false,
      ...(opts.byPath ? { byPath: true } : {}),
      ...(typeof inspected?.mtimeMs === 'number' ? { mtimeMs: inspected.mtimeMs } : {}),
    };
  });

  const current = useSessionStore.getState().pendingComposerAttachments;
  const preCheck = mergeAttachmentsWithLimits(current, candidates);

  const prepared: IncomingAttachmentCandidate[] = [];
  for (const item of preCheck.added) {
    const file = fileMap.get(item.id);
    if (!file) {
      prepared.push(item);
      continue;
    }

    let previewUrl: string | undefined;
    let contextText: string | undefined;
    const size = item.size ?? file.size;

    if (item.kind === 'video') {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        previewUrl = URL.createObjectURL(file);
      }
    } else if (item.kind === 'image') {
      if (item.byPath) {
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          previewUrl = URL.createObjectURL(file);
        }
      } else if (size <= MAX_INLINE_IMAGE_DATA_URL_BYTES) {
        try {
          previewUrl = await readFileAsDataUrl(file);
        } catch {
          if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            previewUrl = URL.createObjectURL(file);
          }
        }
      } else if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        previewUrl = URL.createObjectURL(file);
      }
    } else if (item.byPath) {
      // S20-B: nothing is read in the renderer; the agent gets the path.
    } else if (
      !item.path &&
      isTextContextFile(item.name, item.mimeType) &&
      size > 0 &&
      size <= MAX_INLINE_TEXT_CONTEXT_BYTES
    ) {
      try {
        contextText = await file.text();
      } catch {
        // Ignore read error
      }
    }

    prepared.push({
      ...item,
      previewUrl,
      contextText,
    });
  }

  const liveMerge = useSessionStore.getState().addComposerAttachments(prepared);
  const combined: MergeAttachmentsResult = {
    next: liveMerge.next,
    added: liveMerge.added,
    skippedDuplicates: [...preCheck.skippedDuplicates, ...liveMerge.skippedDuplicates],
    skippedOversize: [...preCheck.skippedOversize, ...liveMerge.skippedOversize],
    skippedCountLimit: [...preCheck.skippedCountLimit, ...liveMerge.skippedCountLimit],
    skippedTotalSize: [...preCheck.skippedTotalSize, ...liveMerge.skippedTotalSize],
    skippedFolders: [...preCheck.skippedFolders, ...liveMerge.skippedFolders],
  };

  const skipSummary = summarizeAttachmentSkips(combined);
  if (skipSummary) {
    useAppStore.getState().pushToast(skipSummary, 'info');
  }

  return combined;
}

export async function handleWorkspaceFolderDrop(dataTransfer: DataTransfer): Promise<boolean> {
  const paths = extractDroppedPaths(dataTransfer, resolveFilePath);
  if (paths.length === 0) {
    useAppStore.getState().pushToast('Drop a folder from Explorer to add a workspace', 'error');
    return false;
  }

  let handledAny = false;
  for (const candidate of paths) {
    if (!window.qoder?.workspace?.validatePath) {
      useAppStore.getState().pushToast('Workspace path validation unavailable', 'error');
      return false;
    }

    const res = await window.qoder.workspace.validatePath(candidate);
    if (!res.ok || !res.resolvedPath) {
      useAppStore
        .getState()
        .pushToast(res.message || 'Only existing folders can be added as workspaces', 'error');
      continue;
    }

    const sessState = useSessionStore.getState();
    const existing = sessState.workspaces.find(
      (w) => normalizePathForCompare(w.path) === normalizePathForCompare(res.resolvedPath!),
    );
    if (existing) {
      sessState.setActiveWorkspaceId(existing.id);
      useAppStore.getState().pushToast(`Workspace "${existing.name}" already exists`, 'info');
      handledAny = true;
      continue;
    }

    const created = await sessState.addWorkspace({
      name: res.name || res.resolvedPath,
      path: res.resolvedPath,
      icon: 'FolderKanban',
      color: '#E5BF52',
      indexed: true,
    });
    useAppStore.getState().pushToast(`Added workspace "${created.name}"`, 'success');
    handledAny = true;
  }

  return handledAny;
}
