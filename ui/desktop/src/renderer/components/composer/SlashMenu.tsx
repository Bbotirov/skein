import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Bot, Eraser, Minimize2, Sparkles, SquareSlash } from 'lucide-react';
import type { SlashCategory, SlashDisplay, SlashItem } from './slashItems';

type Props = {
  items: SlashItem[];
  activeIndex: number;
  category: SlashCategory | 'all';
  /** flat: one list without tabs or headers; the first recentCount items are recent picks. */
  display?: SlashDisplay;
  recentCount?: number;
  isStreaming: boolean;
  onCategory: (c: SlashCategory | 'all') => void;
  onHover: (index: number) => void;
  onPick: (item: SlashItem) => void;
};

const CATEGORIES: Array<SlashCategory | 'all'> = ['all', 'commands', 'skills', 'agents'];

function ItemIcon({ item }: { item: SlashItem }) {
  const style = { color: 'var(--text-muted)', flexShrink: 0 } as const;
  if (item.action === 'compact') return <Minimize2 size={14} style={style} />;
  if (item.action === 'clear') return <Eraser size={14} style={style} />;
  if (item.category === 'agents') return <Bot size={14} style={style} />;
  if (item.category === 'skills') return <Sparkles size={14} style={style} />;
  return <SquareSlash size={14} style={style} />;
}

export function isSlashItemDisabled(item: SlashItem, isStreaming: boolean): boolean {
  return Boolean(item.action) && isStreaming;
}

export function SlashMenu({ items, activeIndex, category, display = 'categoriesOnly', recentCount = 0, isStreaming, onCategory, onHover, onPick }: Props) {
  const { t } = useTranslation();
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  let lastCategory: SlashCategory | 'recent' | null = null;
  const flat = display === 'flat';
  return (
    <div
      data-testid="slash-menu"
      data-display={display}
      role="listbox"
      aria-label={t('slash.title')}
      className="menu-popup"
      onMouseDown={(e) => e.preventDefault()}
      style={{ position: 'absolute', left: 10, right: 10, bottom: 'calc(100% + 6px)', maxWidth: 560, padding: 6, display: 'flex', flexDirection: 'column', gap: 4 }}
    >
      <div style={{ display: 'flex', gap: 4, padding: '2px 2px 4px', borderBottom: '1px solid var(--border-subtle)' }}>
        {!flat && CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            data-testid={`slash-tab-${c}`}
            aria-pressed={category === c}
            onClick={() => onCategory(c)}
            style={{
              fontSize: 11.5,
              padding: '2px 9px',
              borderRadius: 6,
              background: category === c ? 'var(--bg-active)' : 'transparent',
              color: category === c ? 'var(--text-primary)' : 'var(--text-muted)',
            }}
          >
            {t(`slash.tab.${c}`)}
          </button>
        ))}
        <span style={{ marginLeft: 'auto', fontSize: 10.5, color: 'var(--text-faint)', alignSelf: 'center' }}>{t('slash.hint')}</span>
      </div>
      <div ref={listRef} style={{ maxHeight: 300, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
        {items.length === 0 && (
          <div data-testid="slash-empty" style={{ padding: '8px 10px', fontSize: 12, color: 'var(--text-faint)' }}>
            {t('slash.empty')}
          </div>
        )}
        {items.map((item, index) => {
          const group = index < recentCount ? 'recent' : item.category;
          const header = !flat && group !== lastCategory ? group : null;
          lastCategory = group;
          const disabled = isSlashItemDisabled(item, isStreaming);
          const description = item.action ? t(`slash.action.${item.action}`) : item.description;
          return (
            <div key={item.id}>
              {header && (
                <div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.4, color: 'var(--text-faint)', padding: '6px 8px 2px' }}>
                  {header === 'recent' ? t('s25.slash.recent') : t(`slash.tab.${header}`)}
                </div>
              )}
              <button
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                aria-disabled={disabled}
                data-testid="slash-item"
                data-index={index}
                data-category={item.category}
                data-recent={index < recentCount ? 'true' : undefined}
                data-name={item.name}
                data-disabled={disabled}
                title={disabled ? t('slash.stopFirst') : undefined}
                className="menu-item"
                onMouseMove={() => onHover(index)}
                onClick={() => {
                  if (!disabled) onPick(item);
                }}
                style={{
                  background: index === activeIndex ? 'var(--bg-hover)' : undefined,
                  opacity: disabled ? 0.5 : 1,
                  cursor: disabled ? 'not-allowed' : 'pointer',
                  alignItems: 'flex-start',
                }}
              >
                <span className="menu-item-left" style={{ alignItems: 'flex-start', minWidth: 0 }}>
                  <span style={{ paddingTop: 2 }}>
                    <ItemIcon item={item} />
                  </span>
                  <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, textAlign: 'left' }}>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5 }}>/{item.name}</span>
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 460 }}>
                      {disabled ? t('slash.stopFirst') : description}
                    </span>
                  </span>
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
