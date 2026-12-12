import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ContentBlock } from '@agentclientprotocol/sdk/unstable';
import type { MessageAttachment } from '../shared/chat';
import { MAX_ATTACHMENT_SIZE_BYTES } from '../shared/dnd';
import { byPathManifestLine } from '../shared/filePreview';

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
};

const DOCUMENT_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export function isReadableDocument(name: string): boolean {
  return path.extname(name).toLowerCase() in DOCUMENT_MIME;
}

export interface AttachmentBlocksResult {
  blocks: ContentBlock[];
  skipped: string[];
}

function statFile(p: string): fs.Stats | null {
  try {
    const st = fs.statSync(p);
    return st.isFile() ? st : null;
  } catch {
    return null;
  }
}

/**
 * Turns the composer text and attachments into ACP prompt blocks:
 * images → `image` blocks (base64); PDF/DOCX → absolute path plus a pointer to the docs-reader MCP
 * (Goose would inline a `resource_link` as raw bytes); any other file with a path → `resource_link`
 * with the absolute path (Goose expands it into the file text); path-less text → inline text.
 */
export function buildAttachmentPromptBlocks(prompt: string, attachments: MessageAttachment[]): AttachmentBlocksResult {
  const images: ContentBlock[] = [];
  const links: ContentBlock[] = [];
  const notes: string[] = [];
  const skipped: string[] = [];
  const documents: string[] = [];
  const folders: string[] = [];

  const byPath: string[] = [];
  for (const att of attachments) {
    const abs = att.path?.trim() ? path.resolve(att.path.trim()) : '';
    if (att.byPath && abs && att.kind !== 'folder') {
      // S20-B: the path and a manifest, never the content: the agent reads it with its tools.
      const st = statFile(abs);
      if (!st) {
        skipped.push(`${att.name} (file not found)`);
        continue;
      }
      byPath.push(byPathManifestLine({ path: abs, name: att.name, size: st.size, mtimeMs: st.mtimeMs }));
      continue;
    }
    if (att.kind === 'folder') {
      if (!abs) {
        skipped.push(`${att.name} (no folder path)`);
        continue;
      }
      folders.push(att.contextText?.trim() || `Folder ${abs}`);
      continue;
    }
    if (att.kind === 'image') {
      const dataUrl = att.previewUrl?.startsWith('data:') ? /^data:([^;]+);base64,(.+)$/.exec(att.previewUrl) : null;
      if (dataUrl) {
        images.push({ type: 'image', mimeType: dataUrl[1], data: dataUrl[2] });
        continue;
      }
      const st = abs ? statFile(abs) : null;
      if (!st) {
        skipped.push(`${att.name} (file not found)`);
        continue;
      }
      if (st.size > MAX_ATTACHMENT_SIZE_BYTES) {
        skipped.push(`${att.name} (larger than 20 MB)`);
        continue;
      }
      images.push({
        type: 'image',
        mimeType: att.mimeType || IMAGE_MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
        data: fs.readFileSync(abs).toString('base64'),
      });
      continue;
    }

    if (abs) {
      const st = statFile(abs);
      if (!st) {
        skipped.push(`${att.name} (file not found)`);
        continue;
      }
      if (st.size > MAX_ATTACHMENT_SIZE_BYTES) {
        skipped.push(`${att.name} (larger than 20 MB)`);
        continue;
      }
      const ext = path.extname(abs).toLowerCase();
      if (ext in DOCUMENT_MIME) {
        documents.push(abs);
        continue;
      }
      links.push({
        type: 'resource_link',
        uri: pathToFileURL(abs).href,
        name: att.name,
        mimeType: att.mimeType || undefined,
        size: st.size,
      });
      notes.push(`- ${abs}`);
      continue;
    }

    if (att.contextText) {
      notes.push(`[Attachment ${att.name}]\n${att.contextText}`);
    } else {
      skipped.push(`${att.name} (no file path)`);
    }
  }

  const parts: string[] = [];
  if (prompt.trim()) parts.push(prompt.trim());
  if (notes.length > 0) parts.push(`Attached files (absolute paths):\n${notes.join('\n')}`);
  if (folders.length > 0) {
    parts.push(
      `Attached folders (read-only: read files from them as needed; never write, create, move or delete anything inside them):\n${folders.join('\n\n')}`,
    );
  }
  if (byPath.length > 0) {
    parts.push(
      `Local files by path (read-only, not inlined: read what you need with your tools; never write, move or delete them):\n${byPath.join('\n')}`,
    );
  }
  if (documents.length > 0) {
    parts.push(
      `Attached documents — read them with the docs-reader__read_document tool:\n${documents.map((d) => `- ${d}`).join('\n')}`,
    );
  }
  const blocks: ContentBlock[] = [];
  if (parts.length > 0 || (images.length === 0 && links.length === 0)) {
    blocks.push({ type: 'text', text: parts.join('\n\n') || prompt });
  }
  blocks.push(...images, ...links);
  return { blocks, skipped };
}
