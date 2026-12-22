// Plain-text family: encoding detection, markup stripping, RTF, notebooks, mail.
import { Buffer } from 'node:buffer';

const SNIFF_BYTES = 64 * 1024;

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', laquo: '«', raquo: '»',
  hellip: '…', bull: '•', copy: '©', reg: '®', trade: '™', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', euro: '€',
};

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body) => {
    if (body[0] !== '#') return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
    const code = /^#x/i.test(body) ? parseInt(body.slice(2), 16) : Number(body.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

/** Share of Cyrillic letters that form ordinary words: tells cp1251 from cp866 and Latin-1. */
function cyrillicScore(text) {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  if (letters === 0) return 0;
  const lower = text.match(/[а-яё]/g)?.length ?? 0;
  const oddCase = text.match(/[а-яё][А-ЯЁ]/g)?.length ?? 0;
  return (lower - oddCase * 3) / letters;
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTER = /[\u0000-\u0008\u000e-\u001a\u001c-\u001f]/;

function hasUtf16Pattern(bytes, zeroAtOdd) {
  let zeros = 0;
  const pairs = Math.floor(Math.min(bytes.length, 4096) / 2);
  for (let i = 0; i < pairs; i += 1) if (bytes[i * 2 + (zeroAtOdd ? 1 : 0)] === 0) zeros += 1;
  return pairs > 2 && zeros / pairs > 0.4;
}

/** @returns {{ text: string, encoding: string } | null} null when the bytes are not text. */
export function decodeText(buffer) {
  if (buffer.length === 0) return { text: '', encoding: 'utf-8' };
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(buffer), encoding: 'utf-16le' };
  if (buffer[0] === 0xfe && buffer[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(buffer), encoding: 'utf-16be' };
  const head = buffer.subarray(0, SNIFF_BYTES);
  if (head.includes(0)) {
    // Binary data is full of zero bytes too, but decodes to control characters.
    const encoding = [['utf-16le', true], ['utf-16be', false]].find(
      ([name, zeroAtOdd]) => hasUtf16Pattern(head, zeroAtOdd) && !CONTROL_CHARACTER.test(new TextDecoder(name).decode(head)),
    )?.[0];
    if (encoding) return { text: new TextDecoder(encoding).decode(buffer), encoding };
    return null;
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buffer), encoding: 'utf-8' };
  } catch {
    // Not UTF-8: a legacy single-byte encoding or a binary file.
  }
  let control = 0;
  for (const b of head) if (b < 0x20 && b !== 9 && b !== 10 && b !== 13 && b !== 12 && b !== 27) control += 1;
  if (control / head.length > 0.02) return null;
  const candidates = ['windows-1251', 'ibm866', 'koi8-r'].map((encoding) => {
    const sample = new TextDecoder(encoding).decode(head);
    return { encoding, score: cyrillicScore(sample) };
  });
  candidates.sort((a, b) => b.score - a.score);
  const encoding = candidates[0].score > 0.3 ? candidates[0].encoding : 'windows-1252';
  return { text: new TextDecoder(encoding).decode(buffer), encoding };
}

export function htmlToText(html) {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim();
  const body = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|head|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<a\b[^>]*\bhref\s*=\s*["'](https?:[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<h([1-6])\b[^>]*>/gi, (_, level) => `\n\n${'#'.repeat(Number(level))} `)
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(td|th)\s*>/gi, '\t')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|header|footer|h[1-6]|tr|table|ul|ol|blockquote|pre)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  const text = decodeEntities(body).replace(/[ \t]*\n[ \t]*/g, '\n').replace(/[ \t]{2,}/g, ' ');
  return title ? `${decodeEntities(title)}\n\n${text}` : text;
}

const RTF_SKIPPED_GROUPS = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'themedata', 'colorschememapping', 'latentstyles',
  'datastore', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'header', 'footer', 'mmathPr',
]);
const RTF_SYMBOLS = {
  par: '\n', line: '\n', sect: '\n\n', page: '\n\n', row: '\n', cell: '\t', tab: '\t', emdash: '—', endash: '–', bullet: '•',
  lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”',
};

export function rtfToText(source) {
  const codepage = Number(/\\ansicpg(\d+)/.exec(source)?.[1] ?? 1252);
  let decoder;
  try {
    decoder = new TextDecoder(`windows-${codepage}`);
  } catch {
    decoder = new TextDecoder('windows-1252');
  }
  let out = '';
  let pending = [];
  const flush = () => {
    if (pending.length === 0) return;
    out += decoder.decode(Uint8Array.from(pending));
    pending = [];
  };
  const stack = [];
  let state = { skip: false, unicodeSkip: 1 };
  let ignoreChars = 0;
  const token = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|[\r\n]+|([^\\{}\r\n])/gi;
  for (const m of source.matchAll(token)) {
    const [, word, arg, hex, symbol, brace, char] = m;
    if (brace === '{') {
      stack.push({ ...state });
    } else if (brace === '}') {
      flush();
      state = stack.pop() ?? state;
      ignoreChars = 0;
    } else if (word) {
      if (RTF_SKIPPED_GROUPS.has(word)) state.skip = true;
      else if (word === 'uc') state.unicodeSkip = Number(arg ?? 1);
      else if (state.skip) continue;
      else if (word === 'u') {
        flush();
        out += String.fromCharCode((Number(arg) + 65536) % 65536);
        ignoreChars = state.unicodeSkip;
      } else if (word in RTF_SYMBOLS) {
        flush();
        out += RTF_SYMBOLS[word];
      }
    } else if (symbol === '*') {
      state.skip = true;
    } else if (state.skip) {
      continue;
    } else if (hex) {
      if (ignoreChars > 0) ignoreChars -= 1;
      else pending.push(parseInt(hex, 16));
    } else if (symbol) {
      flush();
      if (symbol === '~') out += ' ';
      else if (symbol === '\\' || symbol === '{' || symbol === '}') out += symbol;
    } else if (char) {
      if (ignoreChars > 0) ignoreChars -= 1;
      else {
        flush();
        out += char;
      }
    }
  }
  flush();
  return out;
}

const joined = (value) => (Array.isArray(value) ? value.join('') : String(value ?? ''));

export function notebookToText(source) {
  const nb = JSON.parse(source);
  const cells = Array.isArray(nb.cells) ? nb.cells : [];
  return cells
    .map((cell, i) => {
      const head = `[${i + 1}] ${cell.cell_type ?? 'cell'}`;
      const outputs = (cell.outputs ?? [])
        .map((o) => {
          if (o.text) return joined(o.text);
          if (o.data?.['text/plain']) return joined(o.data['text/plain']);
          if (o.ename) return `${o.ename}: ${o.evalue}`;
          return Object.keys(o.data ?? {}).join(', ');
        })
        .filter(Boolean)
        .join('\n');
      return `${head}\n${joined(cell.source)}${outputs ? `\n--> output\n${outputs}` : ''}`;
    })
    .join('\n\n');
}

function decodeCharset(bytes, charset) {
  try {
    return new TextDecoder(charset || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

function quotedPrintableBytes(text) {
  const soft = text.replace(/=\r?\n/g, '');
  const bytes = [];
  for (let i = 0; i < soft.length; i += 1) {
    const hex = soft[i] === '=' ? /^[0-9a-f]{2}/i.exec(soft.slice(i + 1, i + 3)) : null;
    if (hex) {
      bytes.push(parseInt(hex[0], 16));
      i += 2;
    } else {
      bytes.push(soft.charCodeAt(i) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

function decodeMimeWords(value) {
  return value
    .replace(/\?=\s+=\?/g, '?==?')
    .replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_, charset, kind, body) =>
      decodeCharset(
        kind.toLowerCase() === 'b' ? Buffer.from(body, 'base64') : quotedPrintableBytes(body.replace(/_/g, ' ')),
        charset,
      ),
    );
}

function parseMimePart(raw) {
  const split = /\r?\n\r?\n/.exec(raw);
  const headText = (split ? raw.slice(0, split.index) : raw).replace(/\r?\n[ \t]+/g, ' ');
  const body = split ? raw.slice(split.index + split[0].length) : '';
  const headers = {};
  for (const line of headText.split(/\r?\n/)) {
    const at = line.indexOf(':');
    if (at > 0) headers[line.slice(0, at).toLowerCase()] = line.slice(at + 1).trim();
  }
  return { headers, body };
}

/** `raw` is the mail read as latin1, so every char is one byte. */
export function mailToText(raw) {
  const root = parseMimePart(raw);
  const plain = [];
  const html = [];
  const attachments = [];
  const visit = ({ headers, body }, depth) => {
    const type = headers['content-type'] ?? 'text/plain';
    const boundary = /boundary="?([^";]+)"?/i.exec(type)?.[1];
    if (boundary && depth < 8) {
      for (const chunk of body.split(`--${boundary}`).slice(1)) {
        if (chunk.startsWith('--')) break;
        visit(parseMimePart(chunk.replace(/^\r?\n/, '')), depth + 1);
      }
      return;
    }
    const name = /(?:file)?name\*?="?([^";]+)"?/i.exec(`${headers['content-disposition'] ?? ''};${type}`)?.[1];
    if (name || !/^text\//i.test(type)) {
      attachments.push(`${decodeMimeWords(name ?? '(unnamed)')} (${type.split(';')[0]})`);
      return;
    }
    const encoding = (headers['content-transfer-encoding'] ?? '').toLowerCase();
    let bytes;
    if (encoding === 'base64') bytes = Buffer.from(body, 'base64');
    else if (encoding === 'quoted-printable') bytes = quotedPrintableBytes(body);
    else bytes = Buffer.from(body, 'latin1');
    const text = decodeCharset(bytes, /charset="?([^";\s]+)"?/i.exec(type)?.[1]);
    if (/^text\/html/i.test(type)) html.push(htmlToText(text));
    else plain.push(text);
  };
  visit(root, 0);
  const head = ['from', 'to', 'cc', 'date', 'subject']
    .filter((key) => root.headers[key])
    .map((key) => `${key[0].toUpperCase()}${key.slice(1)}: ${decodeMimeWords(root.headers[key])}`);
  if (attachments.length > 0) head.push(`Attachments: ${attachments.join('; ')}`);
  return `${head.join('\n')}\n\n${(plain.length > 0 ? plain : html).join('\n\n')}`;
}
