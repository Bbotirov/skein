export interface StandaloneToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}
export declare const STANDALONE_TOOLS: StandaloneToolDefinition[];
export declare const STANDALONE_TOOL_NAMES: string[];
export declare function isStandaloneTool(name: string): boolean;
export declare function browserMethodFor(name: string): string;
export declare function openAiTools(): Array<{ type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }>;
export declare function anthropicTools(): Array<{ name: string; description: string; input_schema: Record<string, unknown> }>;
