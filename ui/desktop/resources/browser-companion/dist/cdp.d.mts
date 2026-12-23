import type { CompanionErrorResult } from './errorsCore.mjs';

export declare const ALLOWED_CDP_COMMANDS: ReadonlySet<string>;
export declare function isAllowedCdpCommand(method: string): boolean;

export interface CdpSessionHandle {
  send: (method: string, params?: Record<string, unknown>) => Promise<any>;
  tabId: number;
  owner: string;
}

export interface CdpManager {
  withSession<T>(
    tabId: number,
    fn: (handle: CdpSessionHandle) => Promise<T>,
    options?: { owner?: string; keepAlive?: boolean },
  ): Promise<T>;
  send(tabId: number, method: string, params?: Record<string, unknown>): Promise<any>;
  release(tabId: number, options?: { force?: boolean }): Promise<void>;
  handleNavigation(tabId: number, options?: { forceDetach?: boolean }): Promise<void>;
  status(tabId: number): { attached: boolean; owner: string; refs: number; persistent: boolean };
  dispose(): void;
  toErrorResult(err: unknown): CompanionErrorResult;
}

export declare function createCdpManager(options?: {
  debuggerApi?: any;
  tabsApi?: any;
  protocolVersion?: string;
  onSessionDetached?: ((tabId: number, reason: string) => void) | null;
}): CdpManager;
