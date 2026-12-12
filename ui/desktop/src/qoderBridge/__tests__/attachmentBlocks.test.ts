// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { buildAttachmentPromptBlocks } from '../attachmentBlocks';
import type { MessageAttachment } from '../../shared/chat';
import { buildPdf, buildPng, writeFixture } from './docFixtures.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-att-blocks-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('qoderBridge/attachmentBlocks', () => {
  it('maps image → base64 image, text → resource_link, pdf → path + docs-reader hint', () => {
    const png = writeFixture(dir, 'shot.png', buildPng());
    const txt = writeFixture(dir, 'notes.txt', 'hello');
    const pdf = writeFixture(dir, 'spec.pdf', buildPdf('x'));
    const atts: MessageAttachment[] = [
      { id: '1', name: 'shot.png', kind: 'image', path: png, previewUrl: 'blob:x' },
      { id: '2', name: 'notes.txt', kind: 'file', path: txt, contextText: 'hello' },
      { id: '3', name: 'spec.pdf', kind: 'file', path: pdf },
      { id: '4', name: 'inline.png', kind: 'image', previewUrl: 'data:image/png;base64,QUJD' },
    ];
    const { blocks, skipped } = buildAttachmentPromptBlocks('Look at these', atts);
    expect(skipped).toEqual([]);
    expect(blocks[0]).toMatchObject({ type: 'text' });
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('Look at these');
    expect(text).toContain(`- ${txt}`);
    expect(text).toMatch(/docs-reader__read_document/);
    expect(text).toContain(pdf);
    expect(text).not.toContain('hello');
    expect(blocks.filter((b) => b.type === 'image')).toEqual([
      { type: 'image', mimeType: 'image/png', data: fs.readFileSync(png).toString('base64') },
      { type: 'image', mimeType: 'image/png', data: 'QUJD' },
    ]);
    expect(blocks.filter((b) => b.type === 'resource_link')).toEqual([
      { type: 'resource_link', uri: pathToFileURL(txt).href, name: 'notes.txt', mimeType: undefined, size: 5 },
    ]);
  });

  it('reports missing and oversize files without blocking the prompt', () => {
    const big = path.join(dir, 'big.log');
    fs.writeFileSync(big, '');
    fs.truncateSync(big, 20 * 1024 * 1024 + 1);
    const { blocks, skipped } = buildAttachmentPromptBlocks('hi', [
      { id: 'a', name: 'gone.txt', kind: 'file', path: path.join(dir, 'gone.txt') },
      { id: 'b', name: 'big.log', kind: 'file', path: big },
      { id: 'c', name: 'pasted.md', kind: 'file', contextText: '# pasted' },
    ]);
    expect(skipped).toEqual(['gone.txt (file not found)', 'big.log (larger than 20 MB)']);
    expect(blocks).toHaveLength(1);
    expect((blocks[0] as { text: string }).text).toContain('[Attachment pasted.md]\n# pasted');
  });

  it('S20-B: a by-path attachment goes as a manifest line with a fresh stat, never as content', () => {
    const big = path.join(dir, 'huge.bin');
    fs.writeFileSync(big, '');
    fs.truncateSync(big, 25 * 1024 * 1024);
    const st = fs.statSync(big);
    const { blocks, skipped } = buildAttachmentPromptBlocks('use it', [
      { id: 'p', name: 'huge.bin', kind: 'file', path: big, byPath: true, size: 1 },
      { id: 'q', name: 'gone.bin', kind: 'file', path: path.join(dir, 'gone.bin'), byPath: true },
    ]);
    expect(skipped).toEqual(['gone.bin (file not found)']);
    expect(blocks).toHaveLength(1);
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('by path');
    expect(text).toContain(`- ${big} · ${st.size} bytes · modified ${new Date(st.mtimeMs).toISOString()} · type application/octet-stream`);
  });
});
