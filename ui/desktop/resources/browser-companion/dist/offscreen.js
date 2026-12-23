// Offscreen singleton helper for UTF-8 Blob creation (save_text), screenshot resize/annotation,
// and explicit clipboard reads. Never polls or watches the clipboard in the background.
(() => {
  const blobUrls = new Map();

  async function processScreenshot({ base64, format = 'png', quality = 70, maxLongEdge = 1280, annotations = [], srcCssWidth = 0, srcCssHeight = 0 }) {
    const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
    const raw = atob(String(base64 || ''));
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
    const blob = new Blob([bytes], { type: mime });
    const bitmap = await createImageBitmap(blob);
    try {
      const srcW = bitmap.width || 1;
      const srcH = bitmap.height || 1;
      const longEdge = Math.max(srcW, srcH);
      const scale = longEdge > maxLongEdge ? maxLongEdge / longEdge : 1;
      const outW = Math.max(1, Math.round(srcW * scale));
      const outH = Math.max(1, Math.round(srcH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0, outW, outH);

      if (Array.isArray(annotations) && annotations.length > 0) {
        const refW = Number(srcCssWidth) > 0 ? Number(srcCssWidth) : srcW;
        const refH = Number(srcCssHeight) > 0 ? Number(srcCssHeight) : srcH;
        const sx = outW / refW;
        const sy = outH / refH;
        ctx.save();
        ctx.lineWidth = 2;
        ctx.font = 'bold 12px monospace';
        for (const box of annotations) {
          const x = Math.round(Number(box.x || 0) * sx);
          const y = Math.round(Number(box.y || 0) * sy);
          const w = Math.max(2, Math.round(Number(box.width || 1) * sx));
          const h = Math.max(2, Math.round(Number(box.height || 1) * sy));
          ctx.strokeStyle = '#ff2200';
          ctx.strokeRect(x, y, w, h);
          const tag = String(box.index ?? '');
          if (tag) {
            ctx.fillStyle = '#ffdd00';
            ctx.fillRect(x, Math.max(0, y - 14), Math.max(18, tag.length * 8 + 6), 14);
            ctx.fillStyle = '#000000';
            ctx.fillText(tag, x + 3, Math.max(11, y - 2));
          }
        }
        ctx.restore();
      }

      const dataUrl = format === 'jpeg'
        ? canvas.toDataURL('image/jpeg', Math.max(0.1, Math.min(1, Number(quality || 70) / 100)))
        : canvas.toDataURL('image/png');
      return { ok: true, dataUrl, width: outW, height: outH, srcWidth: srcW, srcHeight: srcH };
    } finally {
      bitmap.close?.();
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    // SK-QA-015: accept messages only from our own extension contexts (not content scripts / tabs).
    if (!sender || sender.id !== chrome.runtime.id || sender.tab) return false;
    if (!msg || typeof msg.type !== 'string') return false;

    if (msg.type === 'offscreen/create-blob') {
      try {
        const text = String(msg.text ?? '');
        const mimeType = String(msg.mimeType || 'text/plain;charset=utf-8');
        const blob = new Blob([text], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const id = msg.id || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
        blobUrls.set(id, url);
        sendResponse({ ok: true, id, url, bytes: blob.size });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
      return false;
    }

    if (msg.type === 'offscreen/revoke-blob') {
      const id = String(msg.id || '');
      const url = blobUrls.get(id) || (typeof msg.url === 'string' ? msg.url : '');
      if (url) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
      blobUrls.delete(id);
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'offscreen/blob-count') {
      sendResponse({ ok: true, count: blobUrls.size });
      return false;
    }

    if (msg.type === 'offscreen/process-screenshot') {
      processScreenshot(msg)
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
      return true;
    }

    if (msg.type === 'offscreen/read-clipboard') {
      if (msg.explicitUserRequest !== true) {
        sendResponse({ ok: false, error: 'Clipboard read requires explicit user request' });
        return false;
      }
      navigator.clipboard
        .readText()
        .then((text) => sendResponse({ ok: true, text: String(text || '') }))
        .catch((err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
      return true;
    }

    return false;
  });
})();
