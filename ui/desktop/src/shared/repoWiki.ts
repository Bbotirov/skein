// S22c-M2 Repo Wiki + Knowledge Cards shared types (local only: generated and stored in <dataDir>/repoWiki).
export type WikiLanguage = 'auto' | 'en' | 'ru';
export type WikiStatus = 'not_generated' | 'generating' | 'generated';
export type WikiGenerationPhase = 'analyzing' | 'summary' | 'pages' | 'cards' | 'done' | 'error' | 'cancelled';
export type WikiGenerationStateName = 'generating' | 'paused' | 'cancelled' | 'error' | 'done';

export interface WikiRepoSummary {
  slug: string;
  name: string;
  path: string;
  pinned: boolean;
  status: WikiStatus;
  pagesCount: number;
  cardsCount: number;
  branch?: string;
  lastGeneratedAt?: string;
  lastCommit?: string;
  autoUpdate: boolean;
  language: WikiLanguage;
  resolvedLanguage?: 'en' | 'ru';
  modelId: string;
  version: number;
}

export interface WikiPageMetaRecord {
  id: string;
  slug: string;
  title: string;
  parent: string | null;
  order: number;
  pinned: boolean;
  updatedAt: string;
  version: number;
  commit?: string;
  summary?: string;
}

export interface WikiPageRecord extends WikiPageMetaRecord {
  content: string;
}

export interface WikiCardHistoryEntry {
  version: number;
  updatedAt: string;
  commit?: string;
  title?: string;
  summary?: string;
  body?: string;
}

export interface WikiCardRecord {
  id: string;
  slug: string;
  title: string;
  summary: string;
  body: string;
  tags: string[];
  links: string[];
  relatedFiles: string[];
  commit?: string;
  pinned: boolean;
  updatedAt: string;
  version: number;
  history?: WikiCardHistoryEntry[];
}

export interface WikiGenerationState {
  repoSlug: string;
  state: WikiGenerationStateName;
  phase: WikiGenerationPhase;
  progress: number;
  language: WikiLanguage;
  resolvedLanguage?: 'en' | 'ru';
  modelId: string;
  modelUsed: boolean;
  pagesTotal: number;
  pagesDone: number;
  cardsTotal: number;
  cardsDone: number;
  taskTarget: string;
  log: string[];
  error?: string;
  startedAt: string;
  endedAt?: string;
  mode: 'full' | 'incremental';
  changedFiles: string[];
}

export interface WikiVersionRecord {
  version: number;
  at: string;
  commit?: string;
  summary: string;
  language?: 'en' | 'ru';
  mode?: 'full' | 'incremental';
  changedFiles?: string[];
}

export interface WikiSettingsView {
  useCardsAsSources: boolean;
}

export interface RepoWikiSnapshot {
  repos: WikiRepoSummary[];
  generation: WikiGenerationState | null;
  settings: WikiSettingsView;
}

export interface WikiPageDetails {
  page: WikiPageRecord;
  versions: Array<{ version: number; updatedAt: string; commit?: string; title: string }>;
  previousContent?: string;
  diff: { added: string[]; removed: string[]; unchanged: number } | null;
}

export interface WikiRepoDetails {
  repo: WikiRepoSummary;
  pages: WikiPageMetaRecord[];
  cards: WikiCardRecord[];
  versions: WikiVersionRecord[];
}

export interface WikiSearchHitView {
  type: 'page' | 'card';
  repoSlug: string;
  repoName: string;
  id: string;
  title: string;
  summary?: string;
  tags: string[];
  relatedFiles: string[];
  score: number;
  snippet: string;
}

export interface WikiGenerationOptions {
  language?: WikiLanguage;
  modelId?: string;
  mode?: 'full' | 'incremental';
}

export interface WikiSettingsPatch {
  useCardsAsSources?: boolean;
}

export interface WikiCardSource {
  repoSlug: string;
  repoName: string;
  card: WikiCardRecord;
  citation: string;
}
