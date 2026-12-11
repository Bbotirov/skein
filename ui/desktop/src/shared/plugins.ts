export const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;
export const PLUGIN_COMMAND_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
/** Session MCP server name for a plugin; its tools reach the model as `plugin-<id>__<tool>`. */
export const pluginMcpName = (id: string): string => `plugin-${id}`;
/** Goose skill slug for a plugin skill. */
export const pluginSkillSlug = (id: string, skill: string): string => `${id}-${skill}`;

export interface PluginEntrypoint {
  /** `global`: a card in More tools. `chat`: an item in the composer's "/" palette. */
  kind: 'global' | 'chat';
  label: string;
  action: 'open-ui' | 'prompt';
  prompt?: string;
  description?: string;
}

export interface PluginCommand {
  name: string;
  description?: string;
  prompt: string;
}

export interface PluginMcpSpec {
  /** `node` runs with Skein's bundled runtime (Electron as Node); anything else is spawned as is. */
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface PluginManifest {
  name: string;
  version: string;
  description: string;
  entrypoints?: PluginEntrypoint[];
  skills?: string[];
  commands?: PluginCommand[];
  hooks?: string;
  mcp?: PluginMcpSpec;
  ui?: string;
}

export interface PluginValidationIssue {
  level: 'error' | 'warning';
  field: string;
  message: string;
}

export interface PluginInfo {
  id: string;
  dir: string;
  /** Listed in installed_plugins.json. */
  registered: boolean;
  /** Listed in settings.json `enabledPlugins` (and registered). */
  enabled: boolean;
  valid: boolean;
  manifest: PluginManifest | null;
  issues: PluginValidationIssue[];
  skills: string[];
  commands: PluginCommand[];
  entrypoints: PluginEntrypoint[];
  hasMcp: boolean;
  hasHooks: boolean;
  /** Hooks are mirrored into the isolated Goose data root while the plugin is on. */
  hooksActive: boolean;
  hasUi: boolean;
  uiPath?: string;
}

export interface PluginsSnapshot {
  pluginsDir: string;
  registryPath: string;
  settingsPath: string;
  templateDir: string;
  hooksSupported: boolean;
  hooksUnsupportedReason?: string;
  plugins: PluginInfo[];
}

export function buildCreatePluginPrompt(dataDir: string): string {
  const d = dataDir.replace(/[\\/]+$/, '');
  const sep = d.includes('\\') ? '\\' : '/';
  const plugins = `${d}${sep}plugins`;
  return [
    'Help me create a local Skein plugin with an interactive UI (MCP App), with global or in-chat entrypoints suited to the use case.',
    'First ask about its users, workflows, UI and interactions, and required Skills, commands, and Connectors.',
    `After confirmation, create it under ${plugins} according to the Skein plugin specification and validate its manifest and directory structure.`,
    `Then add the plugin to "plugins" in ${plugins}${sep}installed_plugins.json, enable it in "enabledPlugins" in ${d}${sep}settings.json, and verify that the UI and features work.`,
  ].join(' ');
}
