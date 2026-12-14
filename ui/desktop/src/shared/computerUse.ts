export interface ComputerWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ComputerWindowInfo {
  id: number;
  app: string;
  processName?: string;
  pid?: number;
  title?: string;
  className?: string;
  zIndex?: number;
  isMinimized?: boolean;
  bounds?: ComputerWindowBounds;
}

export interface ComputerAppInfo {
  id: string;
  displayName?: string;
  isRunning?: boolean;
  windows: ComputerWindowInfo[];
}

export interface ComputerScreenshot {
  id: string;
  url: string;
  width: number;
  height: number;
  originX: number;
  originY: number;
  scaleX?: number;
  scaleY?: number;
  zIndex: number;
  window?: ComputerWindowInfo;
  coordinateGuidance?: string;
}

export interface ComputerAccessibilityElement {
  index: number;
  role: string;
  name: string;
  isPassword?: boolean;
  patterns?: string[];
  bounds: ComputerWindowBounds;
}

export interface ComputerAccessibilityState {
  tree: string;
  focused_element?: string;
  selected_text?: string;
  document_text?: string;
  elements?: ComputerAccessibilityElement[];
}

export interface ComputerWindowState {
  window: ComputerWindowInfo;
  screenshots: ComputerScreenshot[];
  accessibility: ComputerAccessibilityState | null;
}

export interface AppShotAttachment {
  id: string;
  name: string;
  kind: 'image';
  path: string;
  previewUrl?: string;
  size?: number;
  mimeType?: string;
  contextText?: string;
}

export interface AppShotPayload {
  capturedAt: string;
  window: ComputerWindowInfo;
  imagePath: string;
  attachment: AppShotAttachment;
  accessibilitySummary?: string;
}

export interface ComputerUseRuntimeStatus {
  enabled: boolean;
  helperAvailable: boolean;
  helperPath: string;
  appshotEnabled: boolean;
  appshotShortcut: import('./appshot').AppshotShortcut;
  appshotHookRunning: boolean;
  appshotHelperAvailable: boolean;
  appshotReason?: string;
  /** E2E only: loopback trigger endpoint + one-run token of the AppShot listener (no real hook process is started). */
  appshotBridge?: { url: string; token: string };
  browserConnectorEnabled: boolean;
  /** A "playwright" MCP server exists in the Goose config; the browser toggle switches it. */
  browserConnectorConfigured?: boolean;
}

export interface ComputerUseBannerState {
  active: boolean;
  sessionId: string | null;
  toolName: string | null;
}

/**
 * S20-G. Two kinds of desktop tools: the ones that drive the computer (input, focus, launching,
 * closing) and the ones that only look at it or work with files. Only the first kind shows the
 * HUD banner, the green screen frame and the global Esc.
 */
export type ComputerToolClass = 'control' | 'observe';

const COMPUTER_EXTENSION = /computercontroller|computer[\s_-]?use/i;

/** Tools that change what is on screen or what the user's apps hold. */
export const COMPUTER_CONTROL_TOOLS: ReadonlySet<string> = new Set([
  'launch_app',
  'activate_window',
  'click',
  'click_at',
  'double_click',
  'double_click_at',
  'right_click',
  'drag',
  'scroll',
  'scroll_at',
  'move_mouse',
  'type_text',
  'press_key',
  'press_keys',
  'key',
  'close_document',
  'close_window',
  // goose computercontroller: runs automation scripts that can drive the desktop.
  'computer_control',
  'automation_script',
]);

/** Prefixes of tools that only read state or wait (never move input). */
const OBSERVE_PREFIX = /^(list|get|read|wait|screenshot|find|describe|inspect)(_|$)/;
/** Office/file helpers of goose's builtin computercontroller: files, not the desktop. */
const OFFICE_TOOLS = new Set(['docx_tool', 'pdf_tool', 'xlsx_tool', 'pptx_tool', 'cache', 'web_scrape']);

function splitToolName(toolName: string): { ext?: string; name: string } {
  const raw = toolName.trim();
  const sep = raw.lastIndexOf('__');
  if (sep > 0) return { ext: raw.slice(0, sep), name: raw.slice(sep + 2) };
  return { name: raw };
}

/**
 * Classify a tool call: 'control', 'observe', or null when it is not a desktop tool at all.
 * The tool name may carry the extension prefix (`computer-use__type_text`).
 */
export function classifyComputerTool(
  toolName?: string | null,
  extensionName?: string | null,
): ComputerToolClass | null {
  if (!toolName && !extensionName) return null;
  const { ext: prefixExt, name } = splitToolName(toolName ?? '');
  const ext = extensionName?.trim() || prefixExt;
  if (ext && /^browser$/i.test(ext)) return null;
  if (/^browser_/i.test(name.trim())) return null;
  if (!ext || !COMPUTER_EXTENSION.test(ext)) return null;
  const bare = name.toLowerCase().replace(/[\s-]+/g, '_');
  if (COMPUTER_CONTROL_TOOLS.has(bare)) return 'control';
  if (OFFICE_TOOLS.has(bare) || OBSERVE_PREFIX.test(bare)) return 'observe';
  // An unknown tool of a desktop extension: control only when its name says it moves input.
  return /(^|_)(click|drag|scroll|type|press|key|launch|activate|close|move|focus)(_|$)/.test(bare)
    ? 'control'
    : 'observe';
}

/** Delay before the HUD hides after the last control tool, so a series of actions does not flicker. */
export const COMPUTER_CONTROL_HIDE_DELAY_MS = 400;
