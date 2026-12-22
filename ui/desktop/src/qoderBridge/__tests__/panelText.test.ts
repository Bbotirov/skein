import { describe, expect, it } from 'vitest';
import { STANDALONE_TOOL_NAMES } from '../../../resources/browser-companion/extension/agentTools.mjs';
import {
  blocksHtml,
  chatFileName,
  chatMarkdown,
  chooseModel,
  labelledTools,
  outcomeLabel,
  toolLabel,
} from '../../../resources/browser-companion/extension/panelText.mjs';

describe('panel labels', () => {
  it('names every browser tool in both languages', () => {
    const everyTool = [...STANDALONE_TOOL_NAMES, 'connector_web_search'];
    expect(labelledTools().sort()).toEqual([...everyTool].sort());
    for (const name of everyTool) {
      expect(toolLabel(name, 'en')).not.toContain('connector_');
      expect(toolLabel(name, 'ru')).toMatch(/[а-я]/i);
    }
  });

  it('shows an unknown tool or outcome as it is', () => {
    expect(toolLabel('shell', 'ru')).toBe('shell');
    expect(outcomeLabel('timeout', 'en')).toBe('timeout');
    expect(outcomeLabel('denied', 'ru')).toBe('Запрещено');
  });
});

describe('blocksHtml', () => {
  it('renders headings, both kinds of list and paragraphs', () => {
    expect(blocksHtml('# Plan\nIntro\nnext\n\n- one\n- two\n\n3. three\n4. four')).toBe(
      '<div class="md-heading" role="heading" aria-level="3">Plan</div><p>Intro<br>next</p>' +
        '<ul><li>one</li><li>two</li></ul><ol start="3"><li>three</li><li>four</li></ol>'
    );
  });

  it('keeps a numbered list together across blank lines', () => {
    expect(blocksHtml('1. one\n\n2. two')).toBe('<ol><li>one</li><li>two</li></ol>');
  });

  it('renders a table and fills missing cells', () => {
    const html = blocksHtml('| A | B |\n|---|---|\n| 1 | 2 |\n| 3 |');
    expect(html).toContain('<th>A</th><th>B</th>');
    expect(html).toContain('<tr><td>3</td><td></td></tr>');
  });

  it('does not turn dashes, pipes or numbers in prose into structure', () => {
    expect(blocksHtml('a | b\n2026 was -5 degrees')).toBe('<p>a | b<br>2026 was -5 degrees</p>');
  });

  it('adds no markup of its own to escaped input', () => {
    expect(blocksHtml('- &lt;img src=x onerror=1&gt;')).toBe('<ul><li>&lt;img src=x onerror=1&gt;</li></ul>');
  });
});

describe('chat export', () => {
  it('writes both sides and the sources', () => {
    const text = chatMarkdown(
      [
        { role: 'user', text: 'Price?' },
        { role: 'assistant', text: 'Five', sources: [{ url: 'https://a.test/', title: 'Shop' }] },
        { role: 'assistant', text: '' },
      ],
      { title: 'Prices', lang: 'ru' }
    );
    expect(text).toBe('# Prices\n\n## Вы\n\nPrice?\n\n## Skein\n\nFive\n\n- [Shop](https://a.test/)\n');
  });

  it('makes a file name Windows accepts', () => {
    expect(chatFileName('a/b: "c"?..')).toBe('a b c.md');
    expect(chatFileName('???')).toBe('skein-chat.md');
  });
});

describe('chooseModel', () => {
  const models = [{ id: 'a' }, { id: 'b', isDefault: true }];
  it('prefers the remembered model while it still exists', () => {
    expect(chooseModel(models, 'a')).toBe('a');
    expect(chooseModel(models, 'gone')).toBe('b');
    expect(chooseModel([], 'a')).toBe('');
  });
});
