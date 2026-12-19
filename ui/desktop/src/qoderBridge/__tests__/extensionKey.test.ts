// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { BROWSER_CONNECTOR_EXTENSION_ID } from '../../shared/browserConnector';
import { nativeHostManifest } from '../browserConnector/nativeHost';

const require = createRequire(import.meta.url);
const RES = path.join(import.meta.dirname, '../../../resources/browser-companion');
const unzipCrx = require(path.join(import.meta.dirname, '../../../../node_modules/unzip-crx-3')) as (
  crxPath: string,
  destination: string,
) => Promise<unknown>;

function idFromManifestKey(keyBase64: string): string {
  const digest = crypto.createHash('sha256').update(Buffer.from(keyBase64, 'base64')).digest().subarray(0, 16);
  let id = '';
  for (const byte of digest) {
    id += String.fromCharCode(97 + (byte >> 4));
    id += String.fromCharCode(97 + (byte & 0x0f));
  }
  return id;
}

function readVarint(buf: Buffer, offset: number): { value: number; next: number } {
  let result = 0;
  let shift = 0;
  let pos = offset;
  for (;;) {
    if (pos >= buf.length) throw new Error('Truncated protobuf varint');
    const byte = buf[pos];
    pos += 1;
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
  }
  return { value: result, next: pos };
}

function parseProtobuf(buf: Buffer): Array<{ field: number; bytes?: Buffer; varint?: number }> {
  const fields: Array<{ field: number; bytes?: Buffer; varint?: number }> = [];
  let pos = 0;
  while (pos < buf.length) {
    const tag = readVarint(buf, pos);
    pos = tag.next;
    const wireType = tag.value & 7;
    const field = tag.value >> 3;
    if (wireType === 2) {
      const len = readVarint(buf, pos);
      pos = len.next;
      fields.push({ field, bytes: buf.subarray(pos, pos + len.value) });
      pos += len.value;
    } else if (wireType === 0) {
      const v = readVarint(buf, pos);
      pos = v.next;
      fields.push({ field, varint: v.value });
    } else {
      throw new Error(`Unsupported protobuf wire type ${wireType}`);
    }
  }
  return fields;
}

describe('S23.2 extension key / packed CRX', () => {
  it('derives the extension id from manifest.key and uses it for the native host manifest', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(RES, 'extension', 'manifest.json'), 'utf8')) as { key?: string; manifest_version?: number };
    expect(manifest.manifest_version).toBe(3);
    expect(typeof manifest.key).toBe('string');
    const id = idFromManifestKey(String(manifest.key));
    expect(id).toBe(BROWSER_CONNECTOR_EXTENSION_ID);
    const host = nativeHostManifest('C:\\host.json');
    expect(host.allowed_origins).toEqual([`chrome-extension://${BROWSER_CONNECTOR_EXTENSION_ID}/`]);
  });

  it('packs skein.crx as CRX3 signed by the manifest key with the same files as dist', async () => {
    const crxPath = path.join(RES, 'skein.crx');
    expect(fs.existsSync(crxPath)).toBe(true);
    const crx = fs.readFileSync(crxPath);
    expect(crx.subarray(0, 4).toString('ascii')).toBe('Cr24');
    expect(crx.readUInt32LE(4)).toBe(3);
    const headerSize = crx.readUInt32LE(8);
    expect(headerSize).toBeGreaterThan(100);
    const manifest = JSON.parse(fs.readFileSync(path.join(RES, 'dist', 'manifest.json'), 'utf8')) as { key: string; version: string };
    const keyDer = Buffer.from(manifest.key, 'base64');
    expect(idFromManifestKey(manifest.key)).toBe(BROWSER_CONNECTOR_EXTENSION_ID);
    const pkg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../../package.json'), 'utf8')) as { version: string };
    expect(manifest.version).toBe(pkg.version);
    const header = crx.subarray(12, 12 + headerSize);
    const fields = parseProtobuf(header);
    const proofKeys = fields
      .filter((f) => f.field === 2 && f.bytes)
      .map((f) => parseProtobuf(f.bytes!).find((x) => x.field === 1 && x.bytes)?.bytes)
      .filter((b): b is Buffer => Boolean(b));
    expect(proofKeys.some((k) => k.equals(keyDer))).toBe(true);
    const signedHeader = fields.find((f) => f.field === 10000 && f.bytes);
    expect(signedHeader?.bytes).toBeTruthy();
    const crxId = parseProtobuf(signedHeader!.bytes!).find((f) => f.field === 1 && f.bytes)?.bytes;
    expect(crxId?.equals(crypto.createHash('sha256').update(keyDer).digest().subarray(0, 16))).toBe(true);
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-crx-test-'));
    try {
      await unzipCrx(crxPath, outDir);
      const inside = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8')) as { key: string; version: string };
      expect(inside.key).toBe(manifest.key);
      expect(inside.version).toBe(manifest.version);
      expect(fs.existsSync(path.join(outDir, 'background.js'))).toBe(true);
      expect(fs.existsSync(path.join(outDir, 'sidepanel.html'))).toBe(true);
      expect(fs.readFileSync(path.join(outDir, 'agentCore.mjs')).equals(fs.readFileSync(path.join(RES, 'dist', 'agentCore.mjs')))).toBe(true);
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  });
});
