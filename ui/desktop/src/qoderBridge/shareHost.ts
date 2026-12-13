import fs from 'node:fs';
import path from 'node:path';
import { guardShareSavePath } from './pathGuards';
import {
  redactShareDoc,
  serializeShare,
  shareFileName,
  shareToHtml,
  withoutImages,
  type ShareDoc,
  type SharePreview,
  type ShareSaveRequest,
  type ShareSaveResult,
  type ShareFormat,
} from '../shared/shareExport';

const IMAGE_EMBED_MAX_BYTES = 6 * 1024 * 1024;
const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

export interface ShareHostDeps {
  exportsDir: string;
  knownSecrets: () => string[];
  /** Renders a self-contained HTML file to PDF bytes (hidden window, no network). */
  printToPdf: (htmlFile: string) => Promise<Buffer>;
  openFolder: (dir: string) => Promise<void>;
}

/** Local image paths become data URLs so the exported file stands alone; anything else unreadable is dropped. */
export function embedLocalImages(doc: ShareDoc): ShareDoc {
  return {
    ...doc,
    messages: doc.messages.map((m) => ({
      ...m,
      images: m.images.flatMap((img) => {
        if (/^(data:|https?:\/\/)/i.test(img.src)) return [img];
        const mime = IMAGE_MIME[path.extname(img.src).toLowerCase()];
        if (!mime || !path.isAbsolute(img.src)) return [];
        try {
          const st = fs.statSync(img.src);
          if (!st.isFile() || st.size > IMAGE_EMBED_MAX_BYTES) return [];
          return [{ ...img, src: `data:${mime};base64,${fs.readFileSync(img.src).toString('base64')}` }];
        } catch {
          return [];
        }
      }),
    })),
  };
}

export function prepareShareDoc(doc: ShareDoc, includeImages: boolean, knownSecrets: string[]): ShareDoc {
  const base = includeImages ? embedLocalImages(doc) : withoutImages(doc);
  return redactShareDoc(base, knownSecrets);
}

function isShareFormat(v: unknown): v is ShareFormat {
  return v === 'json' || v === 'markdown' || v === 'html' || v === 'pdf';
}

export class ShareHost {
  constructor(private readonly deps: ShareHostDeps) {}

  public defaultDir(): string {
    return this.deps.exportsDir;
  }

  public preview(doc: ShareDoc, format: ShareFormat, includeImages: boolean): SharePreview {
    const prepared = prepareShareDoc(doc, includeImages, this.deps.knownSecrets());
    if (format === 'html' || format === 'pdf') return { format, kind: 'html', content: shareToHtml(prepared) };
    return { format, kind: 'text', content: serializeShare(prepared, format) };
  }

  public async save(req: ShareSaveRequest): Promise<ShareSaveResult> {
    if (!req || !req.doc || !isShareFormat(req.format)) return { ok: false, error: 'Nothing to export' };
    const folder = (req.folder ?? '').trim() || this.deps.exportsDir;
    if (!path.isAbsolute(folder)) return { ok: false, error: `Choose an absolute folder path (got "${folder}")` };
    const doc = prepareShareDoc(req.doc, req.includeImages, this.deps.knownSecrets());
    let target: string;
    try {
      target = guardShareSavePath(folder, shareFileName(doc.title, doc.taskId, req.format));
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    try {
      fs.mkdirSync(folder, { recursive: true });
      let bytes: Buffer;
      if (req.format === 'pdf') {
        const tmp = path.join(this.deps.exportsDir, '.print');
        fs.mkdirSync(tmp, { recursive: true });
        const htmlFile = path.join(tmp, `print-${process.pid}-${Date.now()}.html`);
        fs.writeFileSync(htmlFile, shareToHtml(doc), 'utf8');
        try {
          bytes = await this.deps.printToPdf(htmlFile);
        } finally {
          fs.rmSync(htmlFile, { force: true });
        }
      } else {
        bytes = Buffer.from(serializeShare(doc, req.format), 'utf8');
      }
      fs.writeFileSync(target, bytes);
      if (req.openFolder) await this.deps.openFolder(folder).catch(() => undefined);
      return { ok: true, path: target, bytes: bytes.length };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      const reason =
        code === 'EACCES' || code === 'EPERM'
          ? 'no permission to write there'
          : code === 'ENOENT' || code === 'ENOTDIR'
            ? 'the folder does not exist and could not be created'
            : code === 'EBUSY'
              ? 'the file is open in another program'
              : err instanceof Error
                ? err.message
                : String(err);
      return { ok: false, error: `Could not save ${path.basename(target)}: ${reason}` };
    }
  }
}
