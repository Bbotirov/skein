/**
 * Tracks per-session system-note strings (goal/git/wiki/plan notes) so unchanged notes are not re-sent
 * through ACP on every turn, while a removed note clears Goose's appended block exactly once.
 */
export class SessionNoteCache {
  private readonly notes = new Map<string, Map<string, string>>();

  public shouldSend(sessionId: string, kind: string, text: string): boolean {
    let byKind = this.notes.get(sessionId);
    if (!byKind) {
      if (text === '') return false;
      byKind = new Map<string, string>();
      this.notes.set(sessionId, byKind);
    }
    if (byKind.has(kind)) {
      const prev = byKind.get(kind)!;
      if (prev === text) return false;
      byKind.set(kind, text);
      return true;
    }
    if (text === '') return false;
    byKind.set(kind, text);
    return true;
  }

  public clearSession(sessionId: string): void {
    this.notes.delete(sessionId);
  }
}
