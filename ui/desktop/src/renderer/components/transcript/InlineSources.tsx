import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Globe } from 'lucide-react';
import type { TranscriptMessage } from '../../../shared/chat';
import { collectWebPages, groupPagesByDomain } from '../dock/taskInsights';

export const INLINE_SOURCES_LIMIT = 20;
const COLLAPSED_COUNT = 6;

function isWebUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

/** "Sources" chips under one finished answer: pages its web tools opened, by domain, deduplicated. */
export function InlineSources({ message }: { message: TranscriptMessage }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const groups = useMemo(
    () => groupPagesByDomain(collectWebPages([message], INLINE_SOURCES_LIMIT).filter((p) => isWebUrl(p.url))),
    [message],
  );
  const total = groups.reduce((n, g) => n + g.pages.length, 0);
  if (message.role !== 'assistant' || message.status === 'streaming' || total === 0) return null;

  let budget = expanded ? Infinity : COLLAPSED_COUNT;
  const shown = groups
    .map((g) => {
      const pages = g.pages.slice(0, Math.max(0, budget));
      budget -= pages.length;
      return { domain: g.domain, pages };
    })
    .filter((g) => g.pages.length > 0);

  return (
    <div className="inline-sources" data-testid="inline-sources" data-count={total}>
      <span className="inline-sources-label">
        <Globe size={12} />
        {t('sources.label', { count: total })}
      </span>
      {shown.map((g) => (
        <span key={g.domain} className="inline-sources-group" data-testid="inline-sources-group" data-domain={g.domain}>
          <span className="inline-sources-domain">{g.domain}</span>
          {g.pages.map((p) => (
            <button
              key={p.url}
              type="button"
              className="inline-source-chip"
              data-testid="inline-source-chip"
              data-url={p.url}
              title={p.url}
              onClick={() => {
                if (isWebUrl(p.url)) void window.qoder.app.openExternal(p.url);
              }}
            >
              {p.title}
            </button>
          ))}
        </span>
      ))}
      {total > COLLAPSED_COUNT && (
        <button type="button" className="inline-source-more" data-testid="inline-sources-more" onClick={() => setExpanded((v) => !v)}>
          {expanded ? t('sources.less') : t('sources.more', { count: total - COLLAPSED_COUNT })}
        </button>
      )}
    </div>
  );
}
