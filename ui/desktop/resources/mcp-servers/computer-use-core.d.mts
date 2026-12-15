export const MOUSE_BUTTONS: string[];
export const MAX_MONITOR_INDEX: number;
export const MAX_DRAG_STEPS: number;
export const MAX_SCROLL_DELTA: number;
export const COORDINATE_LIMIT: number;

export interface ClickArgs {
  x: number;
  y: number;
  button: 'left' | 'right' | 'middle';
}
export interface DragArgs extends ClickArgs {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  steps: number;
}
export interface ScrollArgs {
  x: number;
  y: number;
  delta: number;
}
export interface MonitorArgs {
  monitor: number | null;
  all: boolean;
}
export interface WindowTargetArgs {
  hwnd: number | null;
  title_contains: string;
}
export interface ScreenshotResourceResult {
  content: Array<Record<string, unknown>>;
}

export function normalizeButton(button?: unknown): 'left' | 'right' | 'middle';
export function normalizeClickArgs(args: Record<string, unknown>): ClickArgs;
export function normalizeDragArgs(args: Record<string, unknown>): DragArgs;
export function normalizeScrollArgs(args: Record<string, unknown>): ScrollArgs;
export function normalizeMonitorArgs(args: Record<string, unknown>): MonitorArgs;
export function normalizeWindowTarget(args: Record<string, unknown>): WindowTargetArgs;
export function screenshotDirectory(env?: NodeJS.ProcessEnv): string;
export function screenshotFileName(kind: string, now?: Date, rand?: string): string;
export function normalizeToolArgs(tool: string, args: unknown): Record<string, unknown>;
export function screenshotResource(meta: Record<string, unknown>, filePath: string): ScreenshotResourceResult;
export function assertScreenshotFile(filePath: string): number;
