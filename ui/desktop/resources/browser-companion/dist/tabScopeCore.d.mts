export const SCOPE_STORAGE_KEY: string;
export const SCOPE_SETTING_KEY: string;
export const SCOPE_GROUP_TITLE: string;
export const SCOPE_GROUP_COLOR: 'green';
export const SCOPE_STATUS: { readonly IDLE: 'idle'; readonly BUSY: 'busy'; readonly ATTENTION: 'attention' };
export type ScopeOrigin = 'agent' | 'user';
export type ScopeStatus = 'idle' | 'busy' | 'attention';
export interface ScopeTab {
  origin: ScopeOrigin;
  clientId?: string;
}
export interface ScopeState {
  tabs: Record<string, ScopeTab>;
  groups: Record<string, number>;
}
export interface ScopeAddAction {
  kind: 'join' | 'create';
  windowId: number;
  groupId?: number;
}
export function isForbiddenTabUrl(url: unknown): boolean;
export function emptyScope(): ScopeState;
export function sanitizeScope(raw: unknown): ScopeState;
export function pruneScope(state: unknown, liveTabs: Array<number | { id?: number; windowId?: number }>): { state: ScopeState; removed: number[] };
export function scopeTabIds(state: unknown): number[];
export function isTabInScope(state: unknown, tabId: number): boolean;
export function scopeOriginOf(state: unknown, tabId: number): ScopeOrigin | null;
export function groupForWindow(state: unknown, windowId: number): number | null;
export function recordWindowGroup(state: unknown, windowId: number, groupId: number): ScopeState;
export function forgetWindowGroup(state: unknown, windowId: number): ScopeState;
export function addTabToScope(
  state: unknown,
  tabId: number,
  options?: { origin?: ScopeOrigin; windowId?: number; clientId?: string },
): { state: ScopeState; added: boolean; action: ScopeAddAction | null; existing?: boolean };
export function removeTabFromScope(state: unknown, tabId: number): { state: ScopeState; removed: boolean };
export function clearScope(state: unknown): { state: ScopeState; tabIds: number[] };
export function applyGroupChange(
  state: unknown,
  change: { tabId: number; windowId?: number; groupId?: number; ownChange?: boolean },
): { state: ScopeState; action: 'ignore' | 'add' | 'remove'; origin?: ScopeOrigin };
export function titleForStatus(status: string): string;
export function badgeForStatus(status: string): string;
export function badgeColorForStatus(status: string): string | null;
