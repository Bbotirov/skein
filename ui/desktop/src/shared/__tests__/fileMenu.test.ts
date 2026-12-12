import { describe, expect, it } from 'vitest';
import { enabledIds, fileMenuModel, hasTextContent } from '../fileMenu';

const ids = (sections: ReturnType<typeof fileMenuModel>) => sections.map((s) => s.map((i) => i.id));

describe('fileMenuModel', () => {
  it('has the reference order and groups', () => {
    const m = fileMenuModel({ name: 'notes.txt', hasRelative: true, canAddToChat: true, hasOpenWith: true });
    expect(ids(m)).toEqual([['preview', 'saveAs', 'addToChat', 'openWith'], ['reveal', 'copyPath', 'copyRelative'], ['share']]);
    expect(m[0][3].children?.map((c) => [c.id, c.action])).toEqual([
      ['openDefault', 'open'],
      ['openChooser', 'openWith'],
    ]);
  });

  it('disables what the file or place does not allow, with a reason', () => {
    const m = fileMenuModel({ name: 'setup.exe', hasRelative: false, canAddToChat: false, hasOpenWith: false });
    const flat = m.flat();
    expect(flat.find((i) => i.id === 'preview')?.disabledReason).toBe('noPreview');
    expect(flat.find((i) => i.id === 'copyRelative')?.disabledReason).toBe('outsideFolder');
    expect(flat.find((i) => i.id === 'addToChat')?.disabledReason).toBe('noComposer');
    const open = flat.find((i) => i.id === 'openWith')?.children ?? [];
    expect(open[0]).toMatchObject({ id: 'openDefault', confirms: true });
    expect(open[1].disabledReason).toBe('notOnThisSystem');
    expect(enabledIds(m)).toEqual(['saveAs', 'openWith', 'reveal', 'copyPath', 'share']);
  });

  it('copy content only for text-like files', () => {
    expect(hasTextContent('a.md')).toBe(true);
    expect(hasTextContent('a.ts')).toBe(true);
    expect(hasTextContent('a.png')).toBe(false);
    expect(hasTextContent('a.pdf')).toBe(false);
  });
});
