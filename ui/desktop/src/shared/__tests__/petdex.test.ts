import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import {
  compilePetdexPackage,
  parsePetdexManifest,
  petdexCellStyle,
  petdexRowForPhase,
  petdexSlug,
  readImageDims,
  sniffImageMime,
} from '../petdex';
import { PetdexHost } from '../../qoderBridge/petdexHost';
import { loadVendoredJSZip } from '../../qoderBridge/officePreview';

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n += 1) {
    let c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Minimal valid RGB PNG of any size (rows are solid colour so compression stays tiny). */
function buildPng(width: number, height: number, rgb: [number, number, number] = [40, 120, 80]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => rgb).flat())]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function webpVp8x(width: number, height: number, flags = 0): Buffer {
  const buf = Buffer.alloc(32);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(24, 4);
  buf.write('WEBP', 8, 'ascii');
  buf.write('VP8X', 12, 'ascii');
  buf.writeUInt32LE(10, 16);
  buf[20] = flags;
  const w = width - 1;
  const h = height - 1;
  buf[24] = w & 0xff;
  buf[25] = (w >> 8) & 0xff;
  buf[26] = (w >> 16) & 0xff;
  buf[27] = h & 0xff;
  buf[28] = (h >> 8) & 0xff;
  buf[29] = (h >> 16) & 0xff;
  return buf;
}

function webpVp8l(width: number, height: number): Buffer {
  const buf = Buffer.alloc(32);
  buf.write('RIFF', 0, 'ascii');
  buf.write('WEBP', 8, 'ascii');
  buf.write('VP8L', 12, 'ascii');
  buf[20] = 0x2f;
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  buf.writeUInt32LE(bits >>> 0, 21);
  return buf;
}

function makePkgFiles(dir: string, opts: { name?: string; displayName?: string; version?: 1 | 2; png?: Buffer; sheet?: 'webp' | 'png' | 'both' | 'none' } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const version = opts.version ?? 1;
  const rows = version === 2 ? 11 : 9;
  const manifest = {
    name: opts.name ?? 'Star Fox',
    ...(opts.displayName !== undefined ? { displayName: opts.displayName } : { displayName: 'Star Fox' }),
    spriteVersionNumber: version,
  };
  if (opts.displayName === null) delete (manifest as Record<string, unknown>).displayName;
  fs.writeFileSync(path.join(dir, 'pet.json'), JSON.stringify(manifest));
  const png = opts.png ?? buildPng(48 * 8, 52 * rows);
  const sheet = opts.sheet ?? 'png';
  if (sheet === 'png' || sheet === 'both') fs.writeFileSync(path.join(dir, 'spritesheet.png'), png);
  if (sheet === 'webp' || sheet === 'both') fs.writeFileSync(path.join(dir, 'spritesheet.webp'), webpVp8x(48 * 8, 52 * rows));
  return { png, rows };
}

describe('S22c-J Petdex compiler and validator', () => {
  it('parses manifests and builds slugs', () => {
    expect(parsePetdexManifest({ name: 'Mochi', spriteVersionNumber: 1 })).toEqual({ name: 'Mochi', displayName: 'Mochi', spriteVersionNumber: 1 });
    expect(parsePetdexManifest('{"displayName":"Mochi Cat","spriteVersionNumber":2}')).toEqual({ name: 'Mochi Cat', displayName: 'Mochi Cat', spriteVersionNumber: 2 });
    expect(() => parsePetdexManifest('{"spriteVersionNumber":1}')).toThrow(/name.*displayName/);
    expect(() => parsePetdexManifest('{"name":"A","spriteVersionNumber":3}')).toThrow(/must be 1 or 2/);
    expect(() => parsePetdexManifest('{broken')).toThrow(/not valid JSON/);
    expect(petdexSlug('Star Fox!')).toBe('star-fox');
    expect(petdexSlug('!!!')).toBe('pet');
  });

  it('sniffs PNG/WebP and reads dimensions without a decoder', () => {
    const png = buildPng(384, 468);
    expect(sniffImageMime(png)).toBe('image/png');
    expect(readImageDims(png)).toEqual({ mime: 'image/png', width: 384, height: 468, animated: false });
    expect(readImageDims(webpVp8x(384, 572))).toEqual({ mime: 'image/webp', width: 384, height: 572, animated: false });
    expect(readImageDims(webpVp8x(384, 572, 0x02))?.animated).toBe(true);
    expect(readImageDims(webpVp8l(384, 572))).toEqual({ mime: 'image/webp', width: 384, height: 572, animated: false });
    const vp8 = Buffer.alloc(32);
    vp8.write('RIFF', 0, 'ascii');
    vp8.write('WEBP', 8, 'ascii');
    vp8.write('VP8 ', 12, 'ascii');
    vp8[23] = 0x9d;
    vp8[24] = 0x01;
    vp8[25] = 0x2a;
    vp8.writeUInt16LE(384, 26);
    vp8.writeUInt16LE(572, 28);
    expect(readImageDims(vp8)).toEqual({ mime: 'image/webp', width: 384, height: 572, animated: false });
    expect(readImageDims(Buffer.from('not an image at all, just text'))).toBeNull();
  });

  it('compiles valid v1 (8×9) and v2 (8×11) packages with sha256 identity', () => {
    const v1 = compilePetdexPackage({
      petJson: { name: 'Mochi', displayName: 'Mochi Cat', spriteVersionNumber: 1 },
      sheetFile: 'spritesheet.png',
      sheetBytes: buildPng(384, 468),
      now: new Date('2026-12-15T10:00:00.000Z'),
    });
    expect(v1).toMatchObject({
      id: 'petdex:mochi',
      slug: 'mochi',
      name: 'Mochi',
      displayName: 'Mochi Cat',
      spriteVersionNumber: 1,
      mime: 'image/png',
      sheetFile: 'spritesheet.png',
      width: 384,
      height: 468,
      columns: 8,
      rows: 9,
      cellWidth: 48,
      cellHeight: 52,
      compiledAt: '2026-12-15T10:00:00.000Z',
    });
    expect(v1.sha256).toMatch(/^[0-9a-f]{64}$/);
    const v2 = compilePetdexPackage({
      petJson: { name: 'Mochi', spriteVersionNumber: 2 },
      sheetFile: 'spritesheet.webp',
      sheetBytes: webpVp8l(8 * 72, 11 * 78),
    });
    expect(v2).toMatchObject({ spriteVersionNumber: 2, rows: 11, cellWidth: 72, cellHeight: 78, mime: 'image/webp', sheetFile: 'spritesheet.webp' });
    expect(v2.sha256).not.toBe(v1.sha256);
  });

  it('rejects invalid packages with clear messages', () => {
    const goodPng = buildPng(384, 468);
    const base = { petJson: { name: 'Mochi', spriteVersionNumber: 1 }, sheetFile: 'spritesheet.png', sheetBytes: goodPng };
    expect(() => compilePetdexPackage({ ...base, sheetFile: 'other.png' })).toThrow(/expected spritesheet\.webp or spritesheet\.png/);
    expect(() => compilePetdexPackage({ ...base, sheetBytes: Buffer.alloc(0) })).toThrow(/empty/);
    expect(() => compilePetdexPackage({ ...base, sheetBytes: Buffer.from('text') })).toThrow(/PNG or WebP/);
    expect(() => compilePetdexPackage({ ...base, sheetFile: 'spritesheet.webp', sheetBytes: goodPng })).toThrow(/must contain WebP data/);
    expect(() => compilePetdexPackage({ ...base, sheetBytes: webpVp8x(384, 468, 0x02), sheetFile: 'spritesheet.webp' })).toThrow(/animated WebP/);
    // Width not divisible by 8
    expect(() => compilePetdexPackage({ ...base, sheetBytes: buildPng(385, 468) })).toThrow(/not divisible by 8 columns/);
    // Height not divisible by 9 rows
    expect(() => compilePetdexPackage({ ...base, sheetBytes: buildPng(384, 470) })).toThrow(/not divisible by 9 rows/);
    // v2 requires 11 rows
    expect(() =>
      compilePetdexPackage({ ...base, petJson: { name: 'Mochi', spriteVersionNumber: 2 }, sheetBytes: buildPng(384, 468) }),
    ).toThrow(/not divisible by 11 rows/);
    // Cell below 48×52: 36×39 keeps 12:13 but is too small
    expect(() => compilePetdexPackage({ ...base, sheetBytes: buildPng(36 * 8, 39 * 9) })).toThrow(/below the minimum 48×52/);
    // Wrong aspect: 48×56 passes the minimum cell size but breaks w*13 == h*12
    expect(() => compilePetdexPackage({ ...base, sheetBytes: buildPng(48 * 8, 56 * 9) })).toThrow(/aspect must be 12:13/);
    // Oversized sheet
    const big = Buffer.concat([goodPng.subarray(0, 24), Buffer.alloc(14 * 1024 * 1024)]);
    expect(() => compilePetdexPackage({ ...base, sheetBytes: big })).toThrow(/larger than 14 MB/);
    expect(() => parsePetdexManifest('x'.repeat(70 * 1024))).toThrow(/larger than/);
  });

  it('maps states to rows and computes cell geometry', () => {
    expect([petdexRowForPhase('idle'), petdexRowForPhase('running'), petdexRowForPhase('waiting'), petdexRowForPhase('review'), petdexRowForPhase('failed')]).toEqual([0, 1, 2, 3, 4]);
    const g = petdexCellStyle({ columns: 8, rows: 11, cellWidth: 48, cellHeight: 52 }, 1, 3, 128);
    expect(g.scale).toBeCloseTo(128 / 52);
    expect(g.offsetX).toBeCloseTo(-3 * 48 * (128 / 52));
    expect(g.offsetY).toBeCloseTo(-1 * 52 * (128 / 52));
    expect(g.sheetWidth).toBeCloseTo(8 * 48 * (128 / 52));
  });
});

describe('S22c-J PetdexHost: folder/zip import, sha256 cache, list, remove, sheet', () => {
  const dirs: string[] = [];
  const tmp = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-petdex-'));
    dirs.push(d);
    return d;
  };
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  it('imports a folder, caches the compiled appearance by sha256 and serves the sheet', () => {
    const root = tmp();
    const host = new PetdexHost({ dataDir: path.join(root, 'data'), now: () => new Date('2026-12-15T11:00:00.000Z') });
    const pkg = path.join(root, 'mochi');
    makePkgFiles(pkg, { name: 'Mochi', displayName: 'Mochi Cat', version: 1 });
    const first = host.installFromFolder(pkg);
    expect(first.cached).toBe(false);
    expect(first.pet).toMatchObject({ id: 'petdex:mochi', slug: 'mochi', displayName: 'Mochi Cat', spriteVersionNumber: 1, rows: 9, cellWidth: 48, cellHeight: 52 });
    expect(fs.existsSync(path.join(root, 'data', 'pets', 'cache', `${first.pet.sha256}.json`))).toBe(true);
    const again = host.installFromFolder(pkg);
    expect(again.cached).toBe(true);
    expect(again.pet.sha256).toBe(first.pet.sha256);
    expect(host.listInstalled()).toHaveLength(1);
    expect(host.listInstalled()[0].id).toBe('petdex:mochi');
    const sheet = host.sheetDataUrl('petdex:mochi');
    expect(sheet?.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(host.getInstalled('mochi')?.slug).toBe('mochi');
    expect(host.remove('petdex:mochi')).toBe(true);
    expect(host.listInstalled()).toHaveLength(0);
    expect(host.sheetDataUrl('petdex:mochi')).toBeNull();
    expect(host.remove('mochi')).toBe(false);
  });

  it('rejects broken packages with readable errors and leaves installed list untouched', () => {
    const root = tmp();
    const host = new PetdexHost({ dataDir: path.join(root, 'data') });
    const both = path.join(root, 'both');
    makePkgFiles(both, { name: 'Both', sheet: 'both' });
    expect(() => host.installFromFolder(both)).toThrow(/exactly one spritesheet/);
    const none = path.join(root, 'none');
    makePkgFiles(none, { name: 'None', sheet: 'none' });
    expect(() => host.installFromFolder(none)).toThrow(/spritesheet\.webp or spritesheet\.png is missing/);
    const noManifest = path.join(root, 'nomanifest');
    fs.mkdirSync(noManifest, { recursive: true });
    fs.writeFileSync(path.join(noManifest, 'spritesheet.png'), buildPng(384, 468));
    expect(() => host.installFromFolder(noManifest)).toThrow(/pet\.json is missing/);
    const badGrid = path.join(root, 'badgrid');
    makePkgFiles(badGrid, { name: 'Bad', png: buildPng(384, 300) });
    expect(() => host.installFromFolder(badGrid)).toThrow(/not divisible by 9 rows/);
    expect(host.listInstalled()).toHaveLength(0);
    expect(() => host.installFromFolder(path.join(root, 'does-not-exist'))).toThrow(/select a folder/);
  });

  it('imports a zip package (top-level folder allowed) and validates archive contents', async () => {
    const root = tmp();
    const host = new PetdexHost({ dataDir: path.join(root, 'data') });
    type ZipInstance = { file(name: string, data: Buffer | string): void; generateAsync(opts: { type: 'nodebuffer' }): Promise<Buffer> };
    const JSZipCtor = loadVendoredJSZip() as unknown as new () => ZipInstance;
    const zip = new JSZipCtor();
    zip.file('star-fox/pet.json', JSON.stringify({ name: 'Star Fox', displayName: 'Star Fox', spriteVersionNumber: 2 }));
    zip.file('star-fox/spritesheet.png', buildPng(8 * 48, 11 * 52));
    const zipBuf = await zip.generateAsync({ type: 'nodebuffer' });
    const zipPath = path.join(root, 'star-fox.zip');
    fs.writeFileSync(zipPath, zipBuf);
    const res = await host.installFromZip(zipPath);
    expect(res.pet).toMatchObject({ id: 'petdex:star-fox', displayName: 'Star Fox', spriteVersionNumber: 2, rows: 11, cellWidth: 48, cellHeight: 52 });
    expect(res.cached).toBe(false);
    const again = await host.installFromZip(zipPath);
    expect(again.cached).toBe(true);
    expect(host.listInstalled().map((p) => p.slug)).toEqual(['star-fox']);

    const badZip = new JSZipCtor();
    badZip.file('pet.json', JSON.stringify({ name: 'Broken', spriteVersionNumber: 1 }));
    badZip.file('spritesheet.png', buildPng(384, 468));
    badZip.file('spritesheet.webp', webpVp8x(384, 468));
    const badPath = path.join(root, 'bad.zip');
    fs.writeFileSync(badPath, await badZip.generateAsync({ type: 'nodebuffer' }));
    await expect(host.installFromZip(badPath)).rejects.toThrow(/exactly one spritesheet/);
    const notZip = path.join(root, 'not.zip');
    fs.writeFileSync(notZip, 'plain text');
    await expect(host.installFromZip(notZip)).rejects.toThrow(/not a readable zip archive/);
    const emptyZip = new JSZipCtor();
    const emptyPath = path.join(root, 'empty.zip');
    fs.writeFileSync(emptyPath, await emptyZip.generateAsync({ type: 'nodebuffer' }));
    await expect(host.installFromZip(emptyPath)).rejects.toThrow(/pet\.json is missing/);
  });
});
