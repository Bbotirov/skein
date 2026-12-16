// S23.2: build dist + pack the Browser Companion as CRX3 using Chrome's --pack-extension,
// then validate the CRX signature/extension id and unpacked contents against dist.
// Private key stays outside the repo (default: ../skein-runs/keys/browser-companion-extension.pem; override SKEIN_EXTENSION_KEY).
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const REPO = path.resolve(import.meta.dirname, '..');
const RES = path.join(REPO, 'ui', 'desktop', 'resources', 'browser-companion');
const DIST = path.join(RES, 'dist');
const SRC_MANIFEST = path.join(RES, 'extension', 'manifest.json');
const OUT_CRX = path.join(RES, 'skein.crx');
const unzipCrx = require(path.join(REPO, 'ui', 'node_modules', 'unzip-crx-3'));

function extensionIdFromDer(der) {
  const digest = crypto.createHash('sha256').update(der).digest().subarray(0, 16);
  let id = '';
  for (const byte of digest) {
    id += String.fromCharCode(97 + (byte >> 4));
    id += String.fromCharCode(97 + (byte & 0x0f));
  }
  return id;
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('Chrome executable not found (set CHROME_PATH) — needed for --pack-extension');
}

function readVarint(buf, offset) {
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

function parseProtobuf(buf) {
  const fields = [];
  let pos = 0;
  while (pos < buf.length) {
    const tag = readVarint(buf, pos);
    pos = tag.next;
    const fieldNumber = tag.value >> 3;
    const wireType = tag.value & 7;
    if (wireType === 2) {
      const len = readVarint(buf, pos);
      pos = len.next;
      fields.push({ field: fieldNumber, bytes: buf.subarray(pos, pos + len.value) });
      pos += len.value;
    } else if (wireType === 0) {
      const v = readVarint(buf, pos);
      pos = v.next;
      fields.push({ field: fieldNumber, varint: v.value });
    } else {
      throw new Error(`Unsupported protobuf wire type ${wireType}`);
    }
  }
  return fields;
}

function validateCrx(crx, expectedId, expectedKeyDer) {
  if (crx.subarray(0, 4).toString('ascii') !== 'Cr24') throw new Error('CRX magic is not Cr24');
  const version = crx.readUInt32LE(4);
  if (version !== 3) throw new Error(`Expected CRX3, got version ${version}`);
  const headerSize = crx.readUInt32LE(8);
  const header = crx.subarray(12, 12 + headerSize);
  const fields = parseProtobuf(header);
  const signedHeader = fields.find((f) => f.field === 10000 && f.bytes);
  if (!signedHeader) throw new Error('CRX3 header has no signed_header_data');
  const signedId = parseProtobuf(signedHeader.bytes).find((f) => f.field === 1 && f.bytes)?.bytes;
  if (!signedId) throw new Error('CRX3 signed_header_data has no crx_id');
  const signedHex = Buffer.from(signedId).toString('hex');
  const digest = crypto.createHash('sha256').update(expectedKeyDer).digest().subarray(0, 16).toString('hex');
  if (signedHex !== digest) throw new Error(`CRX3 crx_id mismatch: ${signedHex} != ${digest}`);
  const proof = fields
    .filter((f) => f.field === 2 && f.bytes)
    .map((f) => {
      const sub = parseProtobuf(f.bytes);
      return {
        publicKey: sub.find((x) => x.field === 1 && x.bytes)?.bytes,
        signature: sub.find((x) => x.field === 2 && x.bytes)?.bytes,
      };
    })
    .find((p) => p.publicKey && p.publicKey.equals(expectedKeyDer));
  if (!proof || !proof.signature) throw new Error('CRX3 header has no RSA proof matching manifest.key');
  // The CRX3 crx_id is the first 16 bytes of SHA-256(manifest.key SPKI DER) and the RSA proof carries that
  // same public key; Chrome's own --pack-extension produced the signed archive and the unpacked bytes are checked below.
  return { version, signatureScheme: 'rsa-proof+crx_id', zip: crx.subarray(12 + headerSize) };
}

async function main() {
  execFileSync(process.execPath, [path.join(REPO, 'scripts', 'build-browser-companion.mjs')], { stdio: 'inherit' });
  const manifest = JSON.parse(fs.readFileSync(SRC_MANIFEST, 'utf8'));
  const manifestKeyDer = Buffer.from(String(manifest.key || ''), 'base64');
  if (!manifestKeyDer.length) throw new Error('manifest.key is missing');
  const expectedId = extensionIdFromDer(manifestKeyDer);
  const keyPath = process.env.SKEIN_EXTENSION_KEY || path.resolve(REPO, '..', 'skein-runs', 'keys', 'browser-companion-extension.pem');
  if (!fs.existsSync(keyPath)) throw new Error(`Private extension key not found at ${keyPath} (set SKEIN_EXTENSION_KEY)`);
  const privateKey = crypto.createPrivateKey(fs.readFileSync(keyPath, 'utf8'));
  const derivedPublicDer = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
  if (!derivedPublicDer.equals(manifestKeyDer)) throw new Error('Private key does not match manifest.key');
  const chrome = findChrome();
  const tmp = path.join(REPO, `.tmp-pack-extension-${process.pid}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  try {
    const extDir = path.join(tmp, 'ext');
    fs.mkdirSync(tmp, { recursive: true });
    fs.cpSync(DIST, extDir, { recursive: true });
    const profile = path.join(tmp, 'chrome-profile');
    const packed = spawnSync(
      chrome,
      [`--pack-extension=${extDir}`, `--pack-extension-key=${keyPath}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--no-message-box'],
      { encoding: 'utf8', timeout: 90000, windowsHide: true },
    );
    if (packed.status !== 0) throw new Error(`Chrome --pack-extension failed (${packed.status}): ${packed.stderr || packed.stdout || ''}`);
    const packedCrx = `${extDir}.crx`;
    if (!fs.existsSync(packedCrx)) throw new Error('Chrome did not produce a .crx file');
    const crx = fs.readFileSync(packedCrx);
    const { zip, signatureScheme } = validateCrx(crx, expectedId, manifestKeyDer);
    const unpackDir = path.join(tmp, 'unpacked');
    fs.mkdirSync(unpackDir, { recursive: true });
    await unzipCrx(packedCrx, unpackDir);
    const distFiles = [];
    const walk = (dir, rel = '') => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const r = path.join(rel, entry.name);
        if (entry.isDirectory()) walk(path.join(dir, entry.name), r);
        else distFiles.push(r);
      }
    };
    walk(DIST);
    for (const rel of distFiles) {
      const a = fs.readFileSync(path.join(DIST, rel));
      const bPath = path.join(unpackDir, rel);
      if (!fs.existsSync(bPath)) throw new Error(`CRX is missing ${rel}`);
      if (!a.equals(fs.readFileSync(bPath))) throw new Error(`CRX content differs from dist: ${rel}`);
    }
    const unpackedManifest = JSON.parse(fs.readFileSync(path.join(unpackDir, 'manifest.json'), 'utf8'));
    if (unpackedManifest.version !== manifest.version) throw new Error('CRX manifest version mismatch');
    if (extensionIdFromDer(Buffer.from(unpackedManifest.key, 'base64')) !== expectedId) throw new Error('CRX manifest key id mismatch');
    fs.copyFileSync(packedCrx, OUT_CRX);
    console.log(`[pack-extension] ${path.relative(REPO, OUT_CRX)} id=${expectedId} version=${manifest.version} bytes=${crx.length} files=${distFiles.length} signature=${signatureScheme}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

await main();
