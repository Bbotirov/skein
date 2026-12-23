// Offscreen singleton helper for UTF-8 Blob creation (save_text) and explicit clipboard reads.
// Never polls or watches the clipboard in the background.
(() => {
  const blobUrls = new Map();

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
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
