export interface PanelMessage {
  role: string;
  text?: string;
  sources?: { url?: string; title?: string }[];
}

export interface PanelModel {
  id: string;
  isDefault?: boolean;
}

export function toolLabel(name: string, lang: string): string;
export function labelledTools(): string[];
export function outcomeLabel(outcome: string, lang: string): string;
export function blocksHtml(escapedHtml: string): string;
export function chatMarkdown(messages: PanelMessage[], options: { title: string; lang: string }): string;
export function chatFileName(title: string): string;
export function chooseModel(models: PanelModel[], preferredId: string): string;
