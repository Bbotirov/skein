export interface PageTab {
  id?: number;
  title?: string;
  url?: string;
  status?: string;
  active?: boolean;
  openerTabId?: number;
}

export interface PageNow {
  tab: PageTab;
  opened?: boolean;
  elements?: string;
}

type TabUpdateListener = (tabId: number, info: { status?: string }) => void;

export declare function changesPage(method: string): boolean;

export declare function runAndSettle(input: {
  tabs: {
    get: (tabId: number) => Promise<PageTab>;
    onUpdated: {
      addListener: (listener: TabUpdateListener) => void;
      removeListener: (listener: TabUpdateListener) => void;
    };
  };
  trigger: () => Promise<number>;
  graceMs?: number;
  timeoutMs?: number;
}): Promise<PageTab | null>;

export declare function settlePage(input: {
  getTab: () => Promise<PageTab | null>;
  askPage: () => Promise<unknown>;
  isReadable?: (tab: PageTab) => boolean;
  graceMs?: number;
  limitMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<PageTab | null>;

export declare function findOpenedTab(before: PageTab[], after: PageTab[], openerId: number): PageTab | null;

export declare const DEFAULT_WAIT_READY_TIMEOUT_MS: number;
export declare const DEFAULT_DOM_QUIET_MS: number;
export declare const DEFAULT_NETWORK_QUIET_MS: number;

export declare function detectPageGate(input?: {
  url?: string;
  title?: string;
  hasPasswordField?: boolean;
  hasLoginText?: boolean;
  hasTwoFactor?: boolean;
  hasCaptcha?: boolean;
}): { blocked: boolean; code: 'LOGIN_REQUIRED' | 'CAPTCHA_DETECTED' | null; reason: string };

export declare function waitReady(input: {
  probe: () => Promise<{
    url?: string;
    title?: string;
    readyState?: string;
    meaningfulNodes?: number;
    lastMutationAt?: number;
    lastSignificantRequestAt?: number;
    inFlightSignificantRequests?: number;
    gate?: {
      url?: string;
      title?: string;
      hasPasswordField?: boolean;
      hasLoginText?: boolean;
      hasTwoFactor?: boolean;
      hasCaptcha?: boolean;
    };
  } | null>;
  timeoutMs?: number;
  domQuietMs?: number;
  networkQuietMs?: number;
  pollMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<{ ok: boolean; code?: string; error?: string; waitedMs: number; url?: string; title?: string }>;

export declare function createPageReporter(): {
  remember: (tabId: number, elements: string) => void;
  describe: (page: PageNow) => string;
};
