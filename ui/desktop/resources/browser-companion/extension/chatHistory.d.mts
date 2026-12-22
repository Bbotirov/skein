export interface PanelMessage {
  role: string;
  text: string;
  sources?: Array<{ title?: string; url: string }>;
  tools?: Array<{ name: string; status: string; detail?: string }>;
  stopped?: boolean;
  error?: string;
}
export interface PanelChat {
  id: string;
  title: string;
  messages: PanelMessage[];
  updatedAt: number;
}
export function previousChats(chats: PanelChat[], currentId: string): string;
export const MAX_CHATS: number;
export function requestHistory(messages: readonly PanelMessage[]): Array<{ role: string; content: string }>;
export function storedMessages(messages: readonly PanelMessage[] | undefined): PanelMessage[];
export function restoredMessages(
  messages: readonly PanelMessage[],
): Array<PanelMessage & { tools: Array<{ name: string; status: string }>; images: []; status: 'error' | 'aborted' | 'done' }>;
export function newestChats(chats: readonly PanelChat[]): PanelChat[];
export function parseChats(value: unknown, now?: number): PanelChat[];
