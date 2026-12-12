import { spawn } from 'node:child_process';

/**
 * S20-J. System file operations behind the file menu that Electron has no API for.
 * Kept on one object so the E2E run can replace them (QODER_E2E=1 exposes it) instead of
 * opening real system dialogs or overwriting the user's clipboard.
 */
export const systemFileOps = {
  /** The Windows "Open with" chooser for one file. */
  openWith(file: string): Promise<string> {
    if (process.platform !== 'win32') return Promise.resolve('"Open with" is available on Windows');
    return new Promise((resolve) => {
      // OpenAs_RunDLL takes the rest of the command line as the path, spaces included: no quoting.
      const child = spawn('rundll32.exe', [`shell32.dll,OpenAs_RunDLL ${file}`], {
        detached: true,
        stdio: 'ignore',
        windowsVerbatimArguments: true,
      });
      child.once('error', (err) => resolve(err.message));
      child.once('spawn', () => {
        child.unref();
        resolve('');
      });
    });
  },

  /** Puts the file itself on the clipboard (paste into a chat, mail or folder). */
  shareFile(file: string): Promise<string> {
    if (process.platform !== 'win32') return Promise.resolve('Sharing a file is available on Windows');
    return new Promise((resolve) => {
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -LiteralPath $env:SKEIN_SHARE_FILE'],
        { env: { ...process.env, SKEIN_SHARE_FILE: file }, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true },
      );
      let stderr = '';
      child.stderr?.on('data', (d: Buffer) => (stderr += d.toString()));
      const timer = setTimeout(() => {
        child.kill();
        resolve('Timed out putting the file on the clipboard');
      }, 10000);
      child.once('error', (err) => {
        clearTimeout(timer);
        resolve(err.message);
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        resolve(code === 0 ? '' : stderr.trim() || `Clipboard failed (${code})`);
      });
    });
  },
};
