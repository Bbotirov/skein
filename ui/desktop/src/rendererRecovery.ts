import type { WebContents } from 'electron';

const MAX_RELOADS = 3;
const WINDOW_MS = 60_000;

/** False once a page keeps crashing right after each reload, so recovery cannot loop forever. */
export function createReloadBudget(now: () => number = Date.now): () => boolean {
  let recent: number[] = [];
  return () => {
    const at = now();
    recent = recent.filter((t) => at - t < WINDOW_MS);
    if (recent.length >= MAX_RELOADS) return false;
    recent.push(at);
    return true;
  };
}

/** Brings a window back after its page process dies (out of memory, crash); without this it stays blank. */
export function recoverRenderer(webContents: WebContents, log: { error: (...args: unknown[]) => void }): void {
  const mayReload = createReloadBudget();
  webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    const reload = mayReload();
    log.error(`[Main] Window page process ended (${details.reason}, code ${details.exitCode}); ${reload ? 'reloading' : 'giving up'}`);
    // Reloading inside the event would hit the process that is still being torn down.
    if (reload) setTimeout(() => !webContents.isDestroyed() && webContents.reload(), 300);
  });
}
