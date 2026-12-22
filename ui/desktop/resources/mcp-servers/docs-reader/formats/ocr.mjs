// Text recognition for scans and pictures through the OCR engine built into Windows.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ocr.ps1');
const OCR_TIMEOUT_MS = 180_000;

export const MAX_OCR_PAGES = 20;

/** @returns {Promise<Array<{ page: number, width: number, height: number, text: string }>>} */
export async function recognize(filePath, pages = []) {
  if (process.platform !== 'win32') throw new Error('Text recognition is available on Windows only');
  const powershell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Path', path.win32.normalize(filePath)];
  if (pages.length > 0) args.push('-Pages', pages.join(','));
  let stdout;
  try {
    ({ stdout } = await run(powershell, args, { timeout: OCR_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024, windowsHide: true }));
  } catch (err) {
    const reason = String(err.stderr || err.message).split(/\r?\n/).find((line) => line.trim()) ?? 'unknown error';
    throw new Error(`Text recognition failed: ${err.killed ? 'timed out' : reason.trim()}`);
  }
  return stdout.split(/\r?\n/).filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
}
