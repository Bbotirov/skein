// S22c-J Petdex packages: pet.json + one spritesheet.webp|png, 8×9 (v1) / 8×11 (v2) grid,
// cell w>=48, h>=52, w*13 == h*12. Compiled into an appearance and cached by sha256.
import crypto from 'node:crypto';

export const PETDEX_VERSION_SCHEMA = 1 as const;
export const PETDEX_MAX_PET_JSON_BYTES = 64 * 1024;
export const PETDEX_MAX_SPRITESHEET_BYTES = 14 * 1024 * 1024;
export const PETDEX_MAX_ZIP_BYTES = 24 * 1024 * 1024;
export const PETDEX_COLUMNS = 8;
export const PETDEX_GRID_ROWS: Record<1 | 2, number> = { 1: 9, 2: 11 };
export const PETDEX_MIN_CELL_WIDTH = 48;
export const PETDEX_MIN_CELL_HEIGHT = 52;
export const PETDEX_ID_PREFIX = 'petdex:';

export interface PetdexManifest {
  name: string;
  displayName: string;
  spriteVersionNumber: 1 | 2;
}

export interface PetdexSheetDims {
  mime: 'image/png' | 'image/webp';
  width: number;
  height: number;
  animated?: boolean;
}

export interface CompiledPetdex {
  version: typeof PETDEX_VERSION_SCHEMA;
  id: string;
  slug: string;
  name: string;
  displayName: string;
  spriteVersionNumber: 1 | 2;
  mime: 'image/png' | 'image/webp';
  sheetFile: 'spritesheet.webp' | 'spritesheet.png';
  width: number;
  height: number;
  columns: 8;
  rows: 9 | 11;
  cellWidth: number;
  cellHeight: number;
  sha256: string;
  compiledAt: string;
  cached?: boolean;
}

export interface InstalledPetdex extends Omit<CompiledPetdex, 'version'> {
  installedAt: string;
}

export function petdexSlug(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'pet';
}

export function parsePetdexManifest(raw: unknown): PetdexManifest {
  let obj: unknown = raw;
  if (typeof raw === 'string' || Buffer.isBuffer(raw)) {
    const text = String(raw).replace(/^\uFEFF/, '');
    if (Buffer.byteLength(text, 'utf8') > PETDEX_MAX_PET_JSON_BYTES) {
      throw new Error(`Invalid pet.json: file is larger than ${Math.round(PETDEX_MAX_PET_JSON_BYTES / 1024)} KB`);
    }
    try {
      obj = JSON.parse(text);
    } catch {
      throw new Error('Invalid pet.json: not valid JSON');
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('Invalid pet.json: expected a JSON object');
  const o = obj as Record<string, unknown>;
  const rawName = typeof o.name === 'string' ? o.name.trim() : '';
  const rawDisplay = typeof o.displayName === 'string' ? o.displayName.trim() : '';
  if (!rawName && !rawDisplay) throw new Error('Invalid pet.json: "name" or "displayName" is required');
  const version = o.spriteVersionNumber;
  if (version !== 1 && version !== 2) {
    throw new Error('Invalid pet.json: "spriteVersionNumber" must be 1 or 2');
  }
  const name = rawName || rawDisplay;
  const displayName = rawDisplay || rawName;
  if (name.length > 80 || displayName.length > 80) throw new Error('Invalid pet.json: name is too long (max 80 characters)');
  return { name, displayName, spriteVersionNumber: version };
}

export function sniffImageMime(bytes: Uint8Array): 'image/png' | 'image/webp' | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return 'image/png';
  }
  if (bytes.length >= 16) {
    const head = Buffer.from(bytes.subarray(0, 16)).toString('ascii');
    if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp';
  }
  return null;
}

export function readImageDims(bytes: Uint8Array): PetdexSheetDims | null {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const mime = sniffImageMime(buf);
  if (!mime) return null;
  if (mime === 'image/png') {
    if (buf.length < 24) return null;
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    return { mime, width, height, animated: false };
  }
  if (buf.length < 30) return null;
  const chunk = buf.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8X') {
    const flags = buf[20];
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { mime, width, height, animated: (flags & 0x02) !== 0 };
  }
  if (chunk === 'VP8 ') {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { mime, width, height, animated: false };
  }
  if (chunk === 'VP8L') {
    if (buf[20] !== 0x2f) return null;
    const bits = buf.readUInt32LE(21);
    return { mime, width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, animated: false };
  }
  return null;
}

export interface CompilePetdexInput {
  petJson: unknown;
  sheetFile: string;
  sheetBytes: Uint8Array;
  now?: Date;
}

/**
 * Validates manifest + spritesheet and compiles the appearance record. Throws an Error with a clear
 * message for every invalid package so the import dialog can show it verbatim.
 */
export function compilePetdexPackage(input: CompilePetdexInput): CompiledPetdex {
  const manifest = parsePetdexManifest(input.petJson);
  const rows = PETDEX_GRID_ROWS[manifest.spriteVersionNumber];
  const lower = String(input.sheetFile || '').toLowerCase();
  const isPng = lower === 'spritesheet.png';
  const isWebp = lower === 'spritesheet.webp';
  if (!isPng && !isWebp) throw new Error('Invalid package: expected spritesheet.webp or spritesheet.png');
  const bytes = Buffer.from(input.sheetBytes.buffer, input.sheetBytes.byteOffset, input.sheetBytes.byteLength);
  if (bytes.length === 0) throw new Error('Invalid spritesheet: file is empty');
  if (bytes.length > PETDEX_MAX_SPRITESHEET_BYTES) {
    throw new Error(`Invalid spritesheet: file is larger than ${Math.round(PETDEX_MAX_SPRITESHEET_BYTES / 1024 / 1024)} MB`);
  }
  const dims = readImageDims(bytes);
  if (!dims) throw new Error('Invalid spritesheet: expected a PNG or WebP image');
  if (dims.mime !== (isPng ? 'image/png' : 'image/webp')) {
    throw new Error(`Invalid spritesheet: ${input.sheetFile} must contain ${isPng ? 'PNG' : 'WebP'} data (got ${dims.mime})`);
  }
  if (dims.animated) throw new Error('Invalid spritesheet: animated WebP is not supported; provide a single 8×' + rows + ' sheet');
  if (dims.width <= 0 || dims.height <= 0) throw new Error('Invalid spritesheet: image has no size');
  if (dims.width % PETDEX_COLUMNS !== 0) {
    throw new Error(`Invalid spritesheet: width ${dims.width} is not divisible by 8 columns`);
  }
  if (dims.height % rows !== 0) {
    throw new Error(`Invalid spritesheet: height ${dims.height} is not divisible by ${rows} rows for spriteVersionNumber ${manifest.spriteVersionNumber}`);
  }
  const cellWidth = dims.width / PETDEX_COLUMNS;
  const cellHeight = dims.height / rows;
  if (cellWidth < PETDEX_MIN_CELL_WIDTH || cellHeight < PETDEX_MIN_CELL_HEIGHT) {
    throw new Error(`Invalid spritesheet: cell ${cellWidth}×${cellHeight} is below the minimum ${PETDEX_MIN_CELL_WIDTH}×${PETDEX_MIN_CELL_HEIGHT}`);
  }
  if (cellWidth * 13 !== cellHeight * 12) {
    throw new Error(`Invalid spritesheet: cell aspect must be 12:13 (w*13 == h*12), got ${cellWidth}×${cellHeight}`);
  }
  const petJsonStable = JSON.stringify({
    name: manifest.name,
    displayName: manifest.displayName,
    spriteVersionNumber: manifest.spriteVersionNumber,
  });
  const hash = crypto.createHash('sha256');
  hash.update(petJsonStable);
  hash.update('\u0000');
  hash.update(bytes);
  const sha256 = hash.digest('hex');
  const slug = petdexSlug(manifest.name);
  const now = input.now ?? new Date();
  return {
    version: PETDEX_VERSION_SCHEMA,
    id: `${PETDEX_ID_PREFIX}${slug}`,
    slug,
    name: manifest.name,
    displayName: manifest.displayName,
    spriteVersionNumber: manifest.spriteVersionNumber,
    mime: dims.mime,
    sheetFile: isPng ? 'spritesheet.png' : 'spritesheet.webp',
    width: dims.width,
    height: dims.height,
    columns: PETDEX_COLUMNS,
    rows: rows as 9 | 11,
    cellWidth,
    cellHeight,
    sha256,
    compiledAt: now.toISOString(),
  };
}

/**
 * State → sprite row mapping for Petdex sheets (8 frames per row). Both v1 (9 rows) and v2 (11 rows)
 * start with the same rows: 0 idle, 1 working, 2 waiting, 3 review, 4 failed; later rows are optional
 * extras a pack may draw, so only the base rows are used.
 */
export function petdexRowForPhase(phase: string): number {
  switch (phase) {
    case 'running':
      return 1;
    case 'waiting':
      return 2;
    case 'review':
      return 3;
    case 'failed':
      return 4;
    default:
      return 0;
  }
}

export function petdexCellStyle(
  sheet: { columns: number; rows: number; cellWidth: number; cellHeight: number },
  row: number,
  col: number,
  displaySize: number,
): { sheetWidth: number; sheetHeight: number; scale: number; offsetX: number; offsetY: number } {
  const scale = Math.min(displaySize / sheet.cellWidth, displaySize / sheet.cellHeight);
  const safeCol = Math.max(0, Math.min(sheet.columns - 1, Math.round(col)));
  const safeRow = Math.max(0, Math.min(sheet.rows - 1, Math.round(row)));
  return {
    sheetWidth: sheet.columns * sheet.cellWidth * scale,
    sheetHeight: sheet.rows * sheet.cellHeight * scale,
    scale,
    offsetX: -safeCol * sheet.cellWidth * scale,
    offsetY: -safeRow * sheet.cellHeight * scale,
  };
}
