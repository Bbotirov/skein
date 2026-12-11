import fs from 'node:fs';
import path from 'node:path';
import { validateActions, workspaceKey, type ActionsFile, type WorkspaceAction } from '../shared/actions';
import { writeUtf8NoBom } from './providerConfig';

/** One-click workspace Actions, stored in `<dataDir>/actions.json` keyed by workspace folder. */
export class ActionsHost {
  private readonly file: string;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'actions.json');
  }

  private readAll(): ActionsFile {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as unknown;
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as ActionsFile) : {};
    } catch {
      return {};
    }
  }

  public list(workspace: string): WorkspaceAction[] {
    if (!workspace || !path.isAbsolute(workspace)) return [];
    try {
      return validateActions(this.readAll()[workspaceKey(workspace)] ?? []);
    } catch {
      return [];
    }
  }

  public save(workspace: string, actions: unknown): WorkspaceAction[] {
    if (!workspace || !path.isAbsolute(workspace)) throw new Error('Actions need an absolute workspace folder');
    const clean = validateActions(actions);
    const all = this.readAll();
    const key = workspaceKey(workspace);
    if (clean.length) all[key] = clean;
    else delete all[key];
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    writeUtf8NoBom(this.file, `${JSON.stringify(all, null, 2)}\n`);
    return clean;
  }
}
