import { createHighlighter, type Highlighter } from 'shiki';

const SUPPORTED_LANGS = [
  'typescript',
  'tsx',
  'javascript',
  'jsx',
  'json',
  'bash',
  'powershell',
  'python',
  'css',
  'html',
  'markdown',
  'yaml',
  'sql',
  'rust',
  'go',
  'diff',
] as const;

let highlighterPromise: Promise<Highlighter> | null = null;

export function getShikiHighlighter(): Promise<Highlighter> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighter({
      themes: ['github-dark-default', 'github-light-default'],
      langs: [...SUPPORTED_LANGS],
    });
  }
  return highlighterPromise;
}

export function normalizeLanguage(lang?: string): string {
  if (!lang) return 'text';
  const low = lang.trim().toLowerCase();
  const alias: Record<string, string> = {
    ts: 'typescript',
    js: 'javascript',
    sh: 'bash',
    shell: 'bash',
    zsh: 'bash',
    ps1: 'powershell',
    pwsh: 'powershell',
    py: 'python',
    yml: 'yaml',
    md: 'markdown',
  };
  const resolved = alias[low] ?? low;
  return (SUPPORTED_LANGS as readonly string[]).includes(resolved) ? resolved : 'text';
}
