const TOOL_LABELS = {
  connector_list_tabs: { en: 'Listing tabs', ru: 'Смотрю список вкладок' },
  connector_read_tab: { en: 'Reading the page', ru: 'Читаю страницу' },
  connector_snapshot: { en: 'Looking at the page', ru: 'Осматриваю страницу' },
  connector_console: { en: 'Reading the console', ru: 'Читаю консоль' },
  connector_network: { en: 'Checking network requests', ru: 'Проверяю сетевые запросы' },
  connector_extract: { en: 'Extracting data', ru: 'Извлекаю данные' },
  connector_screenshot: { en: 'Taking a screenshot', ru: 'Делаю снимок' },
  connector_navigate: { en: 'Opening a page', ru: 'Открываю страницу' },
  connector_click: { en: 'Clicking', ru: 'Нажимаю' },
  connector_type: { en: 'Typing', ru: 'Печатаю' },
  connector_select: { en: 'Choosing an option', ru: 'Выбираю вариант' },
  connector_scroll: { en: 'Scrolling', ru: 'Прокручиваю' },
  connector_hover: { en: 'Pointing at an element', ru: 'Навожу курсор' },
  connector_double_click: { en: 'Double-clicking', ru: 'Дважды нажимаю' },
  connector_right_click: { en: 'Right-clicking', ru: 'Открываю контекстное меню' },
  connector_drag: { en: 'Dragging', ru: 'Перетаскиваю' },
  connector_press_key: { en: 'Pressing a key', ru: 'Нажимаю клавишу' },
  connector_scroll_to: { en: 'Scrolling to an element', ru: 'Прокручиваю к элементу' },
  connector_wait_for: { en: 'Waiting for the page', ru: 'Жду страницу' },
  connector_back: { en: 'Going back', ru: 'Возвращаюсь назад' },
  connector_forward: { en: 'Going forward', ru: 'Перехожу вперёд' },
  connector_reload: { en: 'Reloading the page', ru: 'Обновляю страницу' },
  connector_switch_tab: { en: 'Switching tabs', ru: 'Переключаю вкладку' },
  connector_close_tab: { en: 'Closing a tab', ru: 'Закрываю вкладку' },
  connector_web_search: { en: 'Searching the web', ru: 'Ищу в интернете' },
  connector_search_site: { en: 'Searching the site', ru: 'Ищу на сайте' },
};

const OUTCOME_LABELS = {
  ok: { en: 'Done', ru: 'Готово' },
  error: { en: 'Failed', ru: 'Ошибка' },
  denied: { en: 'Denied', ru: 'Запрещено' },
  cancelled: { en: 'Cancelled', ru: 'Отменено' },
};

const languageOf = (lang) => (lang === 'ru' ? 'ru' : 'en');

export function toolLabel(name, lang) {
  return TOOL_LABELS[name]?.[languageOf(lang)] ?? String(name ?? '');
}

export const labelledTools = () => Object.keys(TOOL_LABELS);

export function outcomeLabel(outcome, lang) {
  return OUTCOME_LABELS[outcome]?.[languageOf(lang)] ?? String(outcome ?? '');
}

const LIST_ITEM = /^(\s*)(?:[-*•]|(\d+)[.)])\s+(.*)$/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

const cellsOf = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());

function tableHtml(header, rows) {
  const width = header.length;
  const head = header.map((cell) => `<th>${cell}</th>`).join('');
  const body = rows
    .map((row) => `<tr>${Array.from({ length: width }, (_, i) => `<td>${row[i] ?? ''}</td>`).join('')}</tr>`)
    .join('');
  return `<div class="md-table"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function listHtml(items) {
  const tag = items[0].number ? 'ol' : 'ul';
  const start = items[0].number && items[0].number !== '1' ? ` start="${items[0].number}"` : '';
  const body = items
    .map((item) => `<li${item.indent ? ' class="md-nested"' : ''}>${item.lines.join('<br>')}</li>`)
    .join('');
  return `<${tag}${start}>${body}</${tag}>`;
}

/** Input must already be HTML-escaped: the only tags here are the ones this function and its caller add. */
export function blocksHtml(escapedHtml) {
  const lines = String(escapedHtml ?? '').split('\n');
  const html = [];
  let paragraph = [];
  let items = [];

  const flushParagraph = () => {
    if (paragraph.length) html.push(`<p>${paragraph.join('<br>')}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (items.length) html.push(listHtml(items));
    items = [];
  };
  const flush = () => {
    flushParagraph();
    flushList();
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const heading = HEADING.exec(line);
    const item = LIST_ITEM.exec(line);
    if (!line.trim()) {
      flushParagraph();
      if (!LIST_ITEM.test(lines[i + 1] ?? '')) flushList();
    } else if (heading) {
      flush();
      html.push(`<div class="md-heading" role="heading" aria-level="${Math.min(heading[1].length + 2, 6)}">${heading[2]}</div>`);
    } else if (line.includes('|') && TABLE_DIVIDER.test(lines[i + 1] ?? '') && lines[i + 1].includes('-')) {
      flush();
      const rows = [];
      let next = i + 2;
      while (next < lines.length && lines[next].includes('|')) {
        rows.push(cellsOf(lines[next]));
        next += 1;
      }
      html.push(tableHtml(cellsOf(line), rows));
      i = next - 1;
    } else if (item) {
      flushParagraph();
      const entry = { indent: item[1].length > 1, number: item[2], lines: [item[3]] };
      if (items.length && !entry.indent && Boolean(items[0].number) !== Boolean(entry.number)) flushList();
      items.push(entry);
    } else if (items.length && /^\s+/.test(line)) {
      items[items.length - 1].lines.push(line.trim());
    } else {
      flushList();
      paragraph.push(line);
    }
  }
  flush();
  return html.join('');
}

export function chatMarkdown(messages, { title, lang }) {
  const you = lang === 'ru' ? 'Вы' : 'You';
  const turns = messages
    .filter((message) => String(message.text ?? '').trim())
    .map((message) => {
      const sources = (message.sources ?? []).filter((source) => source?.url);
      const links = sources.map((source) => `- [${source.title || source.url}](${source.url})`).join('\n');
      return `## ${message.role === 'user' ? you : 'Skein'}\n\n${message.text.trim()}${links ? `\n\n${links}` : ''}`;
    });
  return `# ${title}\n\n${turns.join('\n\n')}\n`;
}

export function chatFileName(title) {
  const safe = String(title ?? '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .replace(/[. ]+$/, '');
  return `${safe || 'skein-chat'}.md`;
}

export function chooseModel(models, preferredId) {
  const known = models.find((model) => model.id === preferredId);
  return (known ?? models.find((model) => model.isDefault) ?? models[0])?.id ?? '';
}
