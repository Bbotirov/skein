export const ACTION_ICONS = [
  'play',
  'hammer',
  'flask',
  'rocket',
  'bug',
  'terminal',
  'package',
  'refresh',
  'trash',
  'sparkles',
  'branch',
  'globe',
] as const;

export type ActionIcon = (typeof ACTION_ICONS)[number];

export interface WorkspaceAction {
  id: string;
  name: string;
  icon: ActionIcon;
  command: string;
}

export const ACTION_NAME_MAX = 40;
export const ACTION_COMMAND_MAX = 2000;
export const ACTIONS_PER_WORKSPACE_MAX = 30;

export type ActionsFile = Record<string, WorkspaceAction[]>;

/** Key for one workspace: absolute path, case-folded on Windows, without trailing separators. */
export function workspaceKey(dir: string, platform: string = process.platform): string {
  const trimmed = dir.trim().replace(/[\\/]+$/, '');
  const unified = platform === 'win32' ? trimmed.replace(/\//g, '\\').toLowerCase() : trimmed;
  return unified || dir;
}

/** Throws a readable message for the first invalid field; returns trimmed copies. */
export function validateActions(input: unknown): WorkspaceAction[] {
  if (!Array.isArray(input)) throw new Error('Actions must be a list');
  if (input.length > ACTIONS_PER_WORKSPACE_MAX) throw new Error(`At most ${ACTIONS_PER_WORKSPACE_MAX} Actions per workspace`);
  const seen = new Set<string>();
  return input.map((raw, i) => {
    const a = (raw ?? {}) as Partial<WorkspaceAction>;
    const label = `Action ${i + 1}`;
    const name = typeof a.name === 'string' ? a.name.trim() : '';
    if (!name) throw new Error(`${label}: name is required`);
    if (name.length > ACTION_NAME_MAX) throw new Error(`${label}: name is longer than ${ACTION_NAME_MAX} characters`);
    const command = typeof a.command === 'string' ? a.command.trim() : '';
    if (!command) throw new Error(`"${name}": command is required`);
    if (command.length > ACTION_COMMAND_MAX) throw new Error(`"${name}": command is longer than ${ACTION_COMMAND_MAX} characters`);
    // eslint-disable-next-line no-control-regex
    if (/[\x00-\x08\x0b-\x1f\x7f]/.test(command)) throw new Error(`"${name}": command contains control characters`);
    const icon = ACTION_ICONS.includes(a.icon as ActionIcon) ? (a.icon as ActionIcon) : null;
    if (!icon) throw new Error(`"${name}": unknown icon`);
    let id = typeof a.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(a.id) ? a.id : `act-${Date.now().toString(36)}-${i}`;
    if (seen.has(id)) id = `${id}-${i}`;
    seen.add(id);
    return { id, name, icon, command };
  });
}

/** Text typed into the terminal: one line per command line, each followed by Enter. */
export function terminalInput(command: string): string {
  return command
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0)
    .map((l) => `${l}\r`)
    .join('');
}
