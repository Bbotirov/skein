import React, { useEffect, useMemo, useState } from 'react';
import { Marked, type Token, type Tokens } from 'marked';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { Check, Copy, FileCode2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSettingsStore } from '../../store/settingsStore';
import { useAppStore } from '../../store/appStore';
import { usePreviewStore } from '../../store/previewStore';
import { useSessionStore } from '../../store/sessionStore';
import { parseFileRef, resolveFileRef } from '../../../shared/fileRef';
import { getShikiHighlighter, normalizeLanguage } from './shikiSingleton';

/** S20-H: while a message streams, a block is highlighted only after its code stops changing for this long. */
export const STREAMING_HIGHLIGHT_DELAY_MS = 300;

/**
 * `pending`: the fence is not closed yet (still streaming): plain <pre>, no Shiki.
 * `streaming`: the message is streaming: Shiki runs once the code has been stable for 300 ms.
 */
export const CodeBlock: React.FC<{
  code: string;
  lang?: string;
  pending?: boolean;
  streaming?: boolean;
  /** S20-J Preview: no header or frame (the panel toolbar copies), one `.line` per line so line numbers work for plain text too. */
  bare?: boolean;
}> = ({ code, lang, pending = false, streaming = false, bare = false }) => {
  const { t } = useTranslation();
  const themeMode = useSettingsStore((s) => s.settings.appearance.themeMode);
  const [copied, setCopied] = useState(false);
  const [highlighted, setHighlighted] = useState<{ html: string; code: string } | null>(null);

  const normalized = normalizeLanguage(lang);

  useEffect(() => {
    let active = true;
    if (normalized === 'text' || pending) return undefined;
    const run = () =>
      void getShikiHighlighter()
        .then((hl) => {
          if (!active) return;
          const html = hl.codeToHtml(code, {
            lang: normalized,
            theme: themeMode === 'light' ? 'github-light-default' : 'github-dark-default',
          });
          setHighlighted({ html, code });
        })
        .catch(() => {
          if (active) setHighlighted(null);
        });
    const timer = streaming ? window.setTimeout(run, STREAMING_HIGHLIGHT_DELAY_MS) : undefined;
    if (!streaming) run();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [code, normalized, themeMode, pending, streaming]);

  const highlightedHtml = !pending && normalized !== 'text' && highlighted?.code === code ? highlighted.html : null;

  const handleCopy = () => {
    void navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div
      style={{
        margin: bare ? 0 : '10px 0',
        borderRadius: 10,
        border: '1px solid var(--border-subtle)',
        background: 'var(--bg-code)',
        overflow: 'hidden',
      }}
    >
      {!bare && (
      <div
        style={{
          height: 32,
          padding: '0 12px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 11.5,
          color: 'var(--text-muted)',
        }}
      >
        <span style={{ fontFamily: 'var(--font-mono)', textTransform: 'lowercase' }}>
          {lang || 'text'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 11.5,
            color: copied ? 'var(--ok)' : 'var(--text-secondary)',
          }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? t('transcript.copied') : t('transcript.copyCode')}</span>
        </button>
      </div>
      )}

      {highlightedHtml ? (
        <div
          data-highlighted="true"
          className="shiki-container"
          style={{
            padding: '10px 14px',
            overflowX: 'auto',
            fontSize: 12.5,
            lineHeight: 1.55,
            fontFamily: 'var(--font-mono)',
          }}
          dangerouslySetInnerHTML={{ __html: highlightedHtml }}
        />
      ) : (
        <pre
          data-pending={pending ? 'true' : undefined}
          style={{
            margin: 0,
            padding: '10px 14px',
            overflowX: 'auto',
            fontSize: 12.5,
            lineHeight: 1.55,
            fontFamily: 'var(--font-mono)',
            color: 'var(--text-primary)',
          }}
        >
          <code>
            {bare
              ? code.split('\n').map((line, i, all) => (
                  <React.Fragment key={i}>
                    <span className="line">{line}</span>
                    {i < all.length - 1 ? '\n' : null}
                  </React.Fragment>
                ))
              : code}
          </code>
        </pre>
      )}
    </div>
  );
};

const MathBlock: React.FC<{ tex: string; displayMode: boolean }> = ({ tex, displayMode }) => {
  const html = useMemo(() => {
    try {
      return katex.renderToString(tex.trim(), { displayMode, throwOnError: false });
    } catch {
      return tex;
    }
  }, [tex, displayMode]);

  if (displayMode) {
    return (
      <div
        style={{ margin: '10px 0', overflowX: 'auto', textAlign: 'center' }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
};

function renderTextWithFileRefs(
  raw: string,
  onFileRefClick: (ref: string) => void,
  keyPrefix: string,
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = /(\b(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[A-Za-z0-9]+:\d+\b)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(raw.slice(lastIndex, match.index));
    }
    const token = match[0];
    nodes.push(
      <button
        key={`${keyPrefix}-f-${idx++}`}
        type="button"
        onClick={() => onFileRefClick(token)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          padding: '1px 6px',
          borderRadius: 5,
          background: 'var(--bg-raised)',
          border: '1px solid var(--border-subtle)',
          fontFamily: 'var(--font-mono)',
          fontSize: '0.88em',
          color: 'var(--accent)',
        }}
      >
        <FileCode2 size={11} />
        <span>{token}</span>
      </button>,
    );
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < raw.length) {
    nodes.push(raw.slice(lastIndex));
  }
  return nodes;
}

const inlineMathExtension = {
  name: 'inlineMath',
  level: 'inline' as const,
  start(src: string) {
    const idx = src.indexOf('$');
    return idx === -1 ? undefined : idx;
  },
  tokenizer(src: string) {
    const match = /^\$(?!\$)([^\n$]+?)\$/.exec(src);
    if (!match) return undefined;
    return {
      type: 'inlineMath',
      raw: match[0],
      text: match[1].trim(),
    };
  },
};

const mdInstance = new Marked({ gfm: true, breaks: true });
mdInstance.use({ extensions: [inlineMathExtension] });

function renderInlineTokens(
  tokens: Token[] | undefined,
  onFileRefClick: (ref: string) => void,
  prefix: string,
): React.ReactNode {
  if (!tokens) return null;
  return tokens.map((tok, i) => {
    const key = `${prefix}-${i}`;
    if (tok.type === 'inlineMath') {
      return <MathBlock key={key} tex={(tok as unknown as { text: string }).text} displayMode={false} />;
    }
    switch (tok.type) {
      case 'text': {
        const tTok = tok as Tokens.Text;
        if (tTok.tokens) {
          return <React.Fragment key={key}>{renderInlineTokens(tTok.tokens, onFileRefClick, key)}</React.Fragment>;
        }
        return <React.Fragment key={key}>{renderTextWithFileRefs(tTok.text, onFileRefClick, key)}</React.Fragment>;
      }
      case 'strong':
        return <strong key={key}>{renderInlineTokens((tok as Tokens.Strong).tokens, onFileRefClick, key)}</strong>;
      case 'em':
        return <em key={key}>{renderInlineTokens((tok as Tokens.Em).tokens, onFileRefClick, key)}</em>;
      case 'del':
        return <del key={key}>{renderInlineTokens((tok as Tokens.Del).tokens, onFileRefClick, key)}</del>;
      case 'codespan': {
        const raw = (tok as Tokens.Codespan).text;
        const isFileRef = /^(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[A-Za-z0-9]+(?::\d+)?$/.test(raw);
        if (isFileRef) {
          return (
            <button
              key={key}
              type="button"
              onClick={() => onFileRefClick(raw)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '1px 6px',
                borderRadius: 5,
                background: 'var(--bg-raised)',
                border: '1px solid var(--border-subtle)',
                fontFamily: 'var(--font-mono)',
                fontSize: '0.88em',
                color: 'var(--accent)',
              }}
            >
              <FileCode2 size={11} />
              <span>{raw}</span>
            </button>
          );
        }
        return (
          <code
            key={key}
            style={{
              padding: '1px 5px',
              borderRadius: 5,
              background: 'var(--bg-raised)',
              border: '1px solid var(--border-subtle)',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.88em',
            }}
          >
            {raw}
          </code>
        );
      }
      case 'link': {
        const link = tok as Tokens.Link;
        return (
          <a
            key={key}
            href={link.href}
            onClick={(e) => {
              e.preventDefault();
              void window.qoder.app.openExternal(link.href, { preferInApp: true });
            }}
          >
            {renderInlineTokens(link.tokens, onFileRefClick, key)}
          </a>
        );
      }
      case 'br':
        return <br key={key} />;
      default:
        return <React.Fragment key={key}>{tok.raw}</React.Fragment>;
    }
  });
}

function splitBlockMath(markdown: string): Array<{ kind: 'md' | 'math'; content: string }> {
  const parts: Array<{ kind: 'md' | 'math'; content: string }> = [];
  const regex = /\$\$([\s\S]+?)\$\$/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(markdown)) !== null) {
    if (m.index > last) {
      parts.push({ kind: 'md', content: markdown.slice(last, m.index) });
    }
    parts.push({ kind: 'math', content: m[1] });
    last = regex.lastIndex;
  }
  if (last < markdown.length) {
    parts.push({ kind: 'md', content: markdown.slice(last) });
  }
  return parts;
}

/** A fenced code token whose closing fence has not arrived yet. */
export function isOpenFence(raw: string): boolean {
  const m = /^ {0,3}(`{3,}|~{3,})/.exec(raw);
  if (!m) return false;
  const fence = m[1];
  const lines = raw.replace(/\s+$/, '').split('\n');
  if (lines.length < 2) return true;
  const last = lines[lines.length - 1].trim();
  return !(last.startsWith(fence[0].repeat(fence.length)) && /^(`+|~+)$/.test(last));
}

/** S20-H: a streaming message re-renders its markdown at most this often (~25 fps). */
export const STREAMING_MARKDOWN_INTERVAL_MS = 40;

function useThrottledContent(content: string, streaming: boolean): string {
  const [shown, setShown] = useState(content);
  const lastAt = React.useRef(0);
  useEffect(() => {
    if (!streaming) {
      setShown(content);
      return undefined;
    }
    const wait = STREAMING_MARKDOWN_INTERVAL_MS - (performance.now() - lastAt.current);
    if (wait <= 0) {
      lastAt.current = performance.now();
      setShown(content);
      return undefined;
    }
    const id = window.setTimeout(() => {
      lastAt.current = performance.now();
      setShown(content);
    }, wait);
    return () => window.clearTimeout(id);
  }, [content, streaming]);
  return streaming ? shown : content;
}

const MarkdownContentImpl: React.FC<{ content: string; streaming?: boolean }> = ({ content: liveContent, streaming = false }) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const content = useThrottledContent(liveContent, streaming);

  const segments = useMemo(
    () => splitBlockMath(content).map((seg) => (seg.kind === 'md' ? { ...seg, tokens: mdInstance.lexer(seg.content) } : { ...seg, tokens: [] as Token[] })),
    [content],
  );

  // S25-J: `src/a.ts:12` opens in Preview at that line (inside the task folder); without a task it is copied.
  const handleFileRefClick = (ref: string) => {
    const st = useSessionStore.getState();
    const task = st.tasks.find((x) => x.id === st.activeTaskId);
    const parsed = parseFileRef(ref);
    const abs = parsed && task?.cwd ? resolveFileRef(task.cwd, parsed.path) : null;
    if (!abs || !task) {
      void navigator.clipboard.writeText(ref);
      pushToast(t('s31.misc.copiedPath', { path: ref }));
      return;
    }
    void usePreviewStore.getState().openPreview(abs, task.id, parsed?.line);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {segments.map((seg, segIdx) => {
        if (seg.kind === 'math') {
          return <MathBlock key={`math-${segIdx}`} tex={seg.content} displayMode={true} />;
        }

        const tokens = seg.tokens;
        return tokens.map((tok, i) => {
          const key = `tok-${segIdx}-${i}`;
          switch (tok.type) {
            case 'space':
              return null;
            case 'heading': {
              const h = tok as Tokens.Heading;
              const sizes = [20, 17, 15.5, 14.5, 13.5, 13];
              return (
                <div
                  key={key}
                  style={{
                    fontSize: sizes[h.depth - 1] ?? 15,
                    fontWeight: 600,
                    marginTop: 8,
                    marginBottom: 2,
                    color: 'var(--text-primary)',
                  }}
                >
                  {renderInlineTokens(h.tokens, handleFileRefClick, key)}
                </div>
              );
            }
            case 'paragraph':
              return (
                <p key={key} style={{ margin: '2px 0' }}>
                  {renderInlineTokens((tok as Tokens.Paragraph).tokens, handleFileRefClick, key)}
                </p>
              );
            case 'code': {
              const c = tok as Tokens.Code;
              return <CodeBlock key={key} code={c.text} lang={c.lang} streaming={streaming} pending={streaming && isOpenFence(c.raw)} />;
            }
            case 'blockquote': {
              const bq = tok as Tokens.Blockquote;
              return (
                <blockquote
                  key={key}
                  style={{
                    margin: '6px 0',
                    padding: '6px 12px',
                    borderLeft: '3px solid var(--accent-border)',
                    background: 'var(--bg-raised)',
                    borderRadius: '0 8px 8px 0',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {bq.tokens.map((inner, j) =>
                    inner.type === 'paragraph' ? (
                      <p key={`${key}-${j}`} style={{ margin: 0 }}>
                        {renderInlineTokens((inner as Tokens.Paragraph).tokens, handleFileRefClick, `${key}-${j}`)}
                      </p>
                    ) : (
                      <span key={`${key}-${j}`}>{inner.raw}</span>
                    ),
                  )}
                </blockquote>
              );
            }
            case 'list': {
              const list = tok as Tokens.List;
              const Tag = list.ordered ? 'ol' : 'ul';
              return (
                <Tag key={key} style={{ margin: '4px 0', paddingLeft: 20 }}>
                  {list.items.map((item, idx) => (
                    <li key={`${key}-li-${idx}`} style={{ marginBottom: 3 }}>
                      {renderInlineTokens(item.tokens, handleFileRefClick, `${key}-li-${idx}`)}
                    </li>
                  ))}
                </Tag>
              );
            }
            case 'table': {
              const table = tok as Tokens.Table;
              return (
                <div key={key} style={{ overflowX: 'auto', margin: '8px 0' }}>
                  <table
                    style={{
                      width: '100%',
                      borderCollapse: 'collapse',
                      fontSize: 13,
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <thead>
                      <tr style={{ background: 'var(--bg-raised)' }}>
                        {table.header.map((cell, cIdx) => (
                          <th
                            key={`${key}-th-${cIdx}`}
                            style={{
                              textAlign: 'left',
                              padding: '7px 10px',
                              borderBottom: '1px solid var(--border-default)',
                              fontWeight: 600,
                              color: 'var(--text-primary)',
                            }}
                          >
                            {renderInlineTokens(cell.tokens, handleFileRefClick, `${key}-th-${cIdx}`)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {table.rows.map((row, rIdx) => (
                        <tr key={`${key}-tr-${rIdx}`}>
                          {row.map((cell, cIdx) => (
                            <td
                              key={`${key}-td-${rIdx}-${cIdx}`}
                              style={{
                                padding: '7px 10px',
                                borderBottom: '1px solid var(--border-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {renderInlineTokens(cell.tokens, handleFileRefClick, `${key}-td-${rIdx}-${cIdx}`)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            }
            case 'hr':
              return <hr key={key} style={{ border: 'none', borderTop: '1px solid var(--border-subtle)', margin: '8px 0' }} />;
            default:
              return <span key={key}>{tok.raw}</span>;
          }
        });
      })}
    </div>
  );
};

export const MarkdownContent = React.memo(MarkdownContentImpl);
