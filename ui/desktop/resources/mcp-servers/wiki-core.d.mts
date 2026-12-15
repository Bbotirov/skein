export const WIKI_MAX_FILES: number;
export const WIKI_MAX_FILE_BYTES: number;
export const WIKI_MAX_TOTAL_BYTES: number;
export const WIKI_MAX_CARDS: number;
export interface ScannedFile { rel: string; abs: string; size: number; ext: string; lines: number; text: string; }
export interface RepoScan { root: string; files: ScannedFile[]; skipped: Record<string, number>; totalBytes: number; gitignoreRules: number; }
export interface RepoAnalysis {
  fileCount: number;
  totalBytes: number;
  totalLines: number;
  languages: Array<{ name: string; count: number }>;
  directories: Array<{ name: string; files: string[]; fileCount: number; lines: number }>;
  entryFiles: string[];
  skipped: Record<string, number>;
}
export interface DraftPage { id: string; slug: string; title: string; parent: string | null; order: number; summary: string; content: string; }
export interface DraftCard { id: string; slug: string; title: string; summary: string; body: string; tags: string[]; links: string[]; relatedFiles: string[]; commit?: string; }
export interface WikiDraft { pages: DraftPage[]; cards: DraftCard[]; language: 'en' | 'ru'; summaryText: string; }
export interface PageMeta { id: string; slug: string; title: string; parent: string | null; order: number; pinned?: boolean; updatedAt: string; version: number; commit?: string; summary?: string; }
export interface KnowledgeCard { id: string; slug: string; title: string; summary: string; body: string; tags: string[]; links: string[]; relatedFiles: string[]; commit?: string; pinned?: boolean; updatedAt: string; version: number; history?: Array<{ version: number; updatedAt: string; commit?: string; title?: string; summary?: string; body?: string; content?: string }>; }
export interface WikiSearchDoc { repoSlug: string; repoName: string; type: 'page' | 'card'; id: string; title: string; summary?: string; text?: string; body?: string; tags?: string[]; relatedFiles?: string[]; }
export interface WikiSearchHit { type: 'page' | 'card'; repoSlug: string; repoName: string; id: string; title: string; summary?: string; tags: string[]; relatedFiles: string[]; score: number; snippet: string; }
export function slugifyRepoPath(repoPath: string, name?: string): string;
export function parseGitignore(text: string): Array<{ negated: boolean; dirOnly: boolean; re: RegExp }>;
export function isGitignored(relPath: string, isDir: boolean, rules: Array<{ negated: boolean; dirOnly: boolean; re: RegExp }>): boolean;
export function isSecretFile(relPath: string): boolean;
export function containsSecretContent(text: string): boolean;
export function collectRepoFiles(repoRoot: string, opts?: { maxFiles?: number; maxFileBytes?: number; maxTotalBytes?: number }): RepoScan;
export function detectDocLanguage(files: ScannedFile[]): 'en' | 'ru';
export function analyzeRepo(scan: RepoScan): RepoAnalysis;
export function extractSymbols(text: string, ext: string): string[];
export function generateWikiDraft(input: {
  repoName: string;
  language: 'en' | 'ru';
  files: ScannedFile[];
  analysis?: RepoAnalysis;
  commit?: string;
  branch?: string;
  changedFiles?: string[];
  modelSummary?: string;
  packageInfo?: { name?: string; version?: string; dependencies?: Record<string, string>; scripts?: Record<string, string> } | null;
}): WikiDraft;
export function parseCardsJson(raw: unknown): KnowledgeCard[];
export function makeSnippet(text: string, terms: string[], maxLen?: number): string;
export function searchWikiDocs(docs: WikiSearchDoc[], query: string, opts?: { limit?: number; repoSlug?: string }): WikiSearchHit[];
export function diffLines(prevText: string, nextText: string): { added: string[]; removed: string[]; unchanged: number };
export function sha256Text(text: string): string;
