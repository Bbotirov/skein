export declare const DEFAULT_SNAPSHOT_LIMIT: number;

export interface ParsedRef {
  kind: 'v1' | 'v2';
  ref: string;
  docGen: number | null;
  frameKey: string | null;
  nodeSeq: number;
}

export interface SnapshotNode {
  ref: string;
  role: string;
  name: string;
  value?: string;
  checked?: boolean;
  expanded?: boolean;
  selected?: boolean;
  disabled?: boolean;
  bbox?: { x: number; y: number; width: number; height: number };
  frameId: string;
}

export interface FrameEntry {
  cdpFrameId: string;
  chromeFrameId: number | null;
  executionContextId: number | null;
  url: string;
  origin: string;
  depth: number;
  accessible: boolean;
}

export interface InaccessibleFrame {
  cdpFrameId: string;
  chromeFrameId: number | null;
  origin: string;
  reason: string;
}

export interface RefRegistry {
  readonly docGen: number;
  advanceDocument(): number;
  issue(key: string): string;
  retire(ref: string): void;
  validate(rawRef: string, options?: { frame?: string }): { ok: boolean; reason?: string; entry?: { key: string; docGen: number; frameKey: string } };
}

export declare function formatRef(docGen: number, frameKey?: string, nodeSeq?: number): string;
export declare function parseRef(rawRef: string): ParsedRef | null;
export declare function createRefRegistry(options?: { docGen?: number; frameKey?: string }): RefRegistry;
export declare function normalizeFrameTree(
  cdpFrameTree: any,
  options?: { frameContexts?: Array<{ cdpFrameId: string; chromeFrameId?: number; executionContextId?: number; accessible?: boolean }>; inaccessibleFrameIds?: string[] },
): { frames: FrameEntry[]; inaccessibleFrames: InaccessibleFrame[] };
export declare function normalizeAxNodes(
  axNodes: any[],
  options?: { docGen?: number; frameKey?: string; maxNodes?: number; includeBbox?: boolean },
): { nodes: SnapshotNode[]; totalCount: number; truncated: boolean };
export declare function diffSnapshots(
  prev: { documentId?: string; snapshotVersion?: number; nodes: SnapshotNode[] } | null | undefined,
  next: { documentId?: string; snapshotVersion: number; nodes: SnapshotNode[]; totalCount: number; truncated: boolean },
):
  | { diff: false; resetReason: string; snapshotVersion: number; documentId?: string; nodes: SnapshotNode[]; totalCount: number; truncated: boolean }
  | { diff: true; snapshotVersion: number; documentId?: string; added: SnapshotNode[]; removed: string[]; changed: SnapshotNode[]; totalCount: number; truncated: boolean };
