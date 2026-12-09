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
  previewUrl: string;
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
  appshotShortcut: 'shiftShift' | 'ctrlCtrl' | 'altAlt';
  browserConnectorEnabled: boolean;
}

export interface ComputerUseBannerState {
  active: boolean;
  sessionId: string | null;
  toolName: string | null;
}
