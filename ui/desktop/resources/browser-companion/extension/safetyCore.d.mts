export type BrowserActionKind =
  | 'click'
  | 'type'
  | 'select'
  | 'navigate'
  | 'scroll'
  | 'read'
  | 'screenshot'
  | 'clipboard'
  | 'history'
  | 'hover'
  | 'double_click'
  | 'right_click'
  | 'drag'
  | 'press_key'
  | 'scroll_to'
  | 'wait_for'
  | 'extract'
  | 'console'
  | 'network';

export interface BrowserActionDescriptor {
  kind: BrowserActionKind | string;
  url?: string;
  label?: string;
  selector?: string;
  elementText?: string;
  formSubmit?: boolean;
  passwordField?: boolean;
  key?: string;
}

export interface BrowserActionClassification {
  mutating: boolean;
  needsConfirmation: boolean;
  reason: 'form-submit' | 'sensitive-navigation' | 'password-field' | 'clipboard' | 'history' | null;
}

export declare const SENSITIVE_CONFIRM_LABELS: Record<string, { title: string; description: string }>;
export declare const CONFIRM_KIND_BY_REASON: Record<string, string>;
export declare const ACT_TOOLS: string[];
export declare const SITELESS_TOOLS: string[];
export declare function shortToolName(tool: string): string;
export declare function toolNeedsAct(tool: string): boolean;
export declare function toolNeedsSite(tool: string): boolean;
export declare function browserOrigin(rawUrl: string): string;
export declare function isForbiddenBrowserUrl(rawUrl: string): boolean;
export declare function isSensitiveBrowserUrl(rawUrl: string): boolean;
export declare function classifyBrowserAction(action: BrowserActionDescriptor): BrowserActionClassification;
export declare function describeBrowserAction(action: BrowserActionDescriptor): string;
export declare function isActivationKey(rawKey: unknown): boolean;
export declare function activationKeyLabels(rawKey: unknown): { title: string; description: string };
export declare function inspectedTarget(
  inspected: Record<string, unknown> | null | undefined,
  confirmed: boolean,
): { ref?: string; expectLabel?: string };
export declare function isExtensionPageSender(
  sender: { url?: string } | null | undefined,
  extensionBaseUrl: string,
): boolean;
