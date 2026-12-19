import React, { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, ExternalLink, FileSpreadsheet, Presentation, RotateCw, Search, Table2, FileText } from 'lucide-react';
import type { PreviewGrant } from '../../../shared/filePreview';
import { formatFileSize } from '../../../shared/dnd';
import {
  parseOfficeHtmlToNodes,
  type OfficeHtmlNode,
  type OfficePreviewData,
} from '../../../shared/officePreview';
import { runFileAction, usePreviewStore } from '../../store/previewStore';
import { CodeBlock } from '../transcript/MarkdownContent';
import { LoadingState } from '../ui/LoadingState';
import { onTabListKeyDown } from '../ui/tabList';

export type OfficePreviewState =
  | { status: 'loading' }
  | { status: 'too-large' }
  | { status: 'error'; message: string }
  | { status: 'ok'; data: OfficePreviewData };

export interface OfficeViewControls {
  sheetIndex: number;
  setSheetIndex: (idx: number) => void;
  filter: string;
  setFilter: (q: string) => void;
  csvMode: 'table' | 'raw';
  setCsvMode: (m: 'table' | 'raw') => void;
}

export function isOfficePreviewKind(kind: PreviewGrant['kind']): boolean {
  return kind === 'docx' || kind === 'xlsx' || kind === 'csv' || kind === 'pptx';
}

export function useOfficePreview(
  grant: PreviewGrant | undefined,
  sessionId: string,
  enabled: boolean,
): OfficePreviewState {
  const [state, setState] = useState<OfficePreviewState>({ status: 'loading' });
  const grantUrl = grant?.url ?? '';
  const grantPath = grant?.path ?? '';

  useEffect(() => {
    if (!enabled || !grant) return undefined;
    let alive = true;
    setState({ status: 'loading' });
    window.qoder.preview
      .parseOffice(sessionId || '__composer__', grantPath)
      .then((res) => {
        if (!alive) return;
        if (res.tooLarge) {
          setState({ status: 'too-large' });
        } else if (!res.ok || !res.data) {
          setState({ status: 'error', message: res.error ?? 'Failed to parse document' });
        } else {
          setState({ status: 'ok', data: res.data });
        }
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setState({ status: 'error', message: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      alive = false;
    };
  }, [grant, grantUrl, grantPath, sessionId, enabled]);

  return state;
}

function safeHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  const trimmed = href.trim();
  if (/^(?:https?:|mailto:|#)/i.test(trimmed)) return trimmed;
  return undefined;
}

function renderOfficeNodes(nodes: OfficeHtmlNode[], keyPrefix = 'n'): React.ReactNode {
  return nodes.map((node, i) => {
    const key = `${keyPrefix}-${i}`;
    if (node.kind === 'text') return <React.Fragment key={key}>{node.text}</React.Fragment>;

    const children = renderOfficeNodes(node.children, key);
    const { tag, attrs } = node;
    if (tag === 'br') return <br key={key} />;
    if (tag === 'hr') return <hr key={key} />;
    if (tag === 'img') {
      const src = attrs.src && /^data:image\//i.test(attrs.src) ? attrs.src : undefined;
      if (!src) return null;
      return <img key={key} src={src} alt={attrs.alt ?? ''} className="pv-docx-img" />;
    }
    if (tag === 'a') {
      const href = safeHref(attrs.href);
      if (!href) return <span key={key}>{children}</span>;
      return (
        <a
          key={key}
          href={href}
          onClick={(e) => {
            if (!href.startsWith('#')) {
              e.preventDefault();
              void window.qoder.app.openExternal(href);
            }
          }}
        >
          {children}
        </a>
      );
    }
    if (tag === 'td' || tag === 'th') {
      const colSpan = attrs.colspan ? Number(attrs.colspan) : undefined;
      const rowSpan = attrs.rowspan ? Number(attrs.rowspan) : undefined;
      return React.createElement(
        tag,
        {
          key,
          ...(colSpan && colSpan > 1 ? { colSpan } : {}),
          ...(rowSpan && rowSpan > 1 ? { rowSpan } : {}),
        },
        children,
      );
    }
    return React.createElement(tag, { key }, children);
  });
}

function filterSheetRows(rows: string[][], query: string): { header: string[]; body: string[][] } {
  if (rows.length === 0) return { header: [], body: [] };
  const header = rows[0];
  const rest = rows.slice(1);
  const q = query.trim().toLowerCase();
  if (!q) return { header, body: rest };
  return {
    header,
    body: rest.filter((r) => r.some((cell) => cell.toLowerCase().includes(q))),
  };
}

export const OfficeTools: React.FC<{
  grant: PreviewGrant;
  sessionId: string;
  state: OfficePreviewState;
  controls: OfficeViewControls;
}> = ({ grant, sessionId, state, controls }) => {
  const { t } = useTranslation();
  const data = state.status === 'ok' ? state.data : null;

  const openExternalBtn = (
    <button
      type="button"
      className="qv-btn pv-office-open-btn"
      data-testid="preview-office-open-external"
      onClick={() => void runFileAction(grant.path, 'open', sessionId)}
    >
      <ExternalLink size={12} />
      <span>{t('s22b.office.openExternally')}</span>
    </button>
  );

  if (grant.kind === 'docx') {
    return (
      <>
        {data?.kind === 'docx' && (
          <span className="pv-readout pv-readout--muted" data-testid="preview-docx-words">
            {t('s22b.office.wordCount', { count: data.wordCount })}
          </span>
        )}
        <span className="pv-spacer" />
        {openExternalBtn}
      </>
    );
  }

  if (grant.kind === 'pptx') {
    return (
      <>
        <span className="files-badge pv-office-outline-badge" data-testid="preview-pptx-outline-badge">
          <Presentation size={11} /> {t('s22b.office.outlineBadge')}
        </span>
        {data?.kind === 'pptx' && (
          <span className="pv-readout pv-readout--muted" data-testid="preview-pptx-count">
            {data.slides.length}
          </span>
        )}
        <span className="pv-spacer" />
        {openExternalBtn}
      </>
    );
  }

  if (grant.kind === 'xlsx') {
    const activeSheet = data?.kind === 'xlsx' ? data.sheets[controls.sheetIndex] ?? data.sheets[0] : undefined;
    return (
      <>
        <div className="pv-office-filter-wrap">
          <Search size={12} />
          <input
            type="text"
            className="pv-office-filter"
            data-testid="preview-xlsx-filter"
            aria-label={t('s22b.office.filterPlaceholder')}
            placeholder={t('s22b.office.filterPlaceholder')}
            value={controls.filter}
            onChange={(e) => controls.setFilter(e.target.value)}
          />
        </div>
        {activeSheet && (
          <span className="pv-readout pv-readout--muted" data-testid="preview-xlsx-dims">
            {t('s22b.office.rowsCols', { rows: activeSheet.totalRows, cols: activeSheet.totalCols })}
          </span>
        )}
        <span className="pv-spacer" />
        {openExternalBtn}
      </>
    );
  }

  // csv
  const csvData = data?.kind === 'csv' ? data : null;
  const delimLabel = csvData?.delimiter === '\t' ? 'TAB' : csvData?.delimiter ?? ',';
  return (
    <>
      <div className="pv-office-mode-group" role="group">
        <button
          type="button"
          className="pv-btn pv-btn--text"
          data-testid="preview-csv-mode-table"
          aria-pressed={controls.csvMode === 'table'}
          onClick={() => controls.setCsvMode('table')}
        >
          <Table2 size={12} /> {t('s22b.office.tableView')}
        </button>
        <button
          type="button"
          className="pv-btn pv-btn--text"
          data-testid="preview-csv-mode-raw"
          aria-pressed={controls.csvMode === 'raw'}
          onClick={() => controls.setCsvMode('raw')}
        >
          <FileText size={12} /> {t('s22b.office.rawView')}
        </button>
      </div>
      {controls.csvMode === 'table' && (
        <div className="pv-office-filter-wrap">
          <Search size={12} />
          <input
            type="text"
            className="pv-office-filter"
            data-testid="preview-csv-filter"
            aria-label={t('s22b.office.filterPlaceholder')}
            placeholder={t('s22b.office.filterPlaceholder')}
            value={controls.filter}
            onChange={(e) => controls.setFilter(e.target.value)}
          />
        </div>
      )}
      {csvData && (
        <span className="pv-readout pv-readout--muted" data-testid="preview-csv-dims">
          {t('s22b.office.delimiter', { char: delimLabel })} · {t('s22b.office.rowsCols', { rows: csvData.totalRows, cols: csvData.totalCols })}
        </span>
      )}
      <span className="pv-spacer" />
      <button
        type="button"
        className="pv-btn"
        data-testid="preview-csv-copy"
        title={t('preview.tools.copyContent')}
        aria-label={t('preview.tools.copyContent')}
        onClick={() => void runFileAction(grant.path, 'copyContent', sessionId)}
      >
        <Copy size={13} />
      </button>
      {openExternalBtn}
    </>
  );
};

export const OfficeView: React.FC<{
  grant: PreviewGrant;
  sessionId: string;
  state: OfficePreviewState;
  controls: OfficeViewControls;
}> = ({ grant, sessionId, state, controls }) => {
  const { t } = useTranslation();
  const sheetTabsId = useId();
  const reloadTab = usePreviewStore((s) => s.reloadTab);

  const docxNodes = useMemo(() => {
    if (state.status !== 'ok' || state.data.kind !== 'docx') return [];
    return parseOfficeHtmlToNodes(state.data.html);
  }, [state]);

  if (state.status === 'loading') {
    return <LoadingState label={t('s22b.office.loading')} skeletonLines={4} testId="preview-office-loading" />;
  }

  if (state.status === 'too-large') {
    return (
      <div className="pv-notice" data-testid="preview-office-too-large">
        <FileSpreadsheet size={32} />
        <span>{t('s22b.office.tooLarge', { size: formatFileSize(grant.size) })}</span>
        <button type="button" className="qv-btn" onClick={() => void runFileAction(grant.path, 'open', sessionId)}>
          <ExternalLink size={13} aria-hidden="true" /> {t('s22b.office.openExternally')}
        </button>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="pv-notice pv-notice--error" data-testid="preview-office-error">
        <span>{t('s22b.office.loadFailed', { error: state.message })}</span>
        <div className="office-notice-actions">
          <button type="button" className="qv-btn" onClick={() => void reloadTab(grant.grantId)}>
            <RotateCw size={12} aria-hidden="true" /> {t('preview.reload')}
          </button>
          <button type="button" className="qv-btn" onClick={() => void runFileAction(grant.path, 'open', sessionId)}>
            <ExternalLink size={12} aria-hidden="true" /> {t('s22b.office.openExternally')}
          </button>
        </div>
      </div>
    );
  }

  const { data } = state;

  if (data.kind === 'docx') {
    return (
      <div className="pv-office-scroll selectable-text" data-testid="preview-docx">
        {data.warnings.length > 0 && (
          <div className="pv-office-banner" data-testid="preview-docx-warnings">
            {t('s22b.office.warnings', { count: data.warnings.length })}
          </div>
        )}
        <article className="pv-docx">{renderOfficeNodes(docxNodes)}</article>
      </div>
    );
  }

  if (data.kind === 'xlsx') {
    const sheets = data.sheets;
    const sheet = sheets[controls.sheetIndex] ?? sheets[0];
    if (!sheet) {
      return <div className="pv-notice">{t('s22b.office.emptySheet')}</div>;
    }
    const { header, body } = filterSheetRows(sheet.rows, controls.filter);
    return (
      <div className="pv-office-sheet-wrap" data-testid="preview-xlsx">
        {sheets.length > 1 && (
          <div className="pv-office-sheet-tabs" role="tablist" aria-label={t('s22b.office.sheets')} onKeyDown={onTabListKeyDown}>
            {sheets.map((s, idx) => {
              const active = idx === controls.sheetIndex;
              return (
                <button
                  key={`${s.name}-${idx}`}
                  type="button"
                  role="tab"
                  id={`${sheetTabsId}-tab-${idx}`}
                  aria-selected={active}
                  aria-controls={`${sheetTabsId}-panel`}
                  tabIndex={active ? 0 : -1}
                  data-testid="preview-xlsx-sheet-tab"
                  data-sheet={s.name}
                  className={`pv-office-sheet-tab${active ? ' pv-office-sheet-tab--active' : ''}`}
                  onClick={() => controls.setSheetIndex(idx)}
                >
                  {s.name}
                </button>
              );
            })}
          </div>
        )}
        {sheet.truncated && (
          <div className="pv-office-banner">
            {t('s22b.office.truncatedRows', { shown: sheet.rows.length })}
          </div>
        )}
        {sheet.rows.length === 0 ? (
          <div className="pv-notice">{t('s22b.office.emptySheet')}</div>
        ) : (
          <div
            className="pv-office-table-scroll selectable-text"
            id={`${sheetTabsId}-panel`}
            role="tabpanel"
            aria-labelledby={`${sheetTabsId}-tab-${Math.min(controls.sheetIndex, sheets.length - 1)}`}
          >
            <table className="pv-table" data-testid="preview-xlsx-table">
              <thead>
                <tr>
                  <th className="pv-table-rn">#</th>
                  {header.map((cell, ci) => (
                    <th key={ci}>{cell}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.map((row, ri) => (
                  <tr key={ri}>
                    <td className="pv-table-rn">{ri + 2}</td>
                    {header.map((_h, ci) => (
                      <td key={ci}>{row[ci] ?? ''}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  if (data.kind === 'csv') {
    if (controls.csvMode === 'raw') {
      return (
        <div className="pv-office-scroll selectable-text" data-testid="preview-csv-raw">
          <div className="pv-code pv-code--lines">
            <CodeBlock code={data.rawText} lang="text" bare />
          </div>
        </div>
      );
    }
    const { header, body } = filterSheetRows(data.rows, controls.filter);
    return (
      <div className="pv-office-sheet-wrap" data-testid="preview-csv">
        {data.truncated && (
          <div className="pv-office-banner">
            {t('s22b.office.truncatedRows', { shown: data.rows.length })}
          </div>
        )}
        {data.rows.length === 0 ? (
          <div className="pv-notice">{t('s22b.office.emptySheet')}</div>
        ) : (
          <div className="pv-office-table-scroll selectable-text">
            <table className="pv-table" data-testid="preview-csv-table">
              <thead>
                <tr>
                  <th className="pv-table-rn">#</th>
                  {header.map((cell, ci) => (
                    <th key={ci}>{cell}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.map((row, ri) => (
                  <tr key={ri}>
                    <td className="pv-table-rn">{ri + 2}</td>
                    {header.map((_h, ci) => (
                      <td key={ci}>{row[ci] ?? ''}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  // pptx outline
  return (
    <div className="pv-office-scroll selectable-text" data-testid="preview-pptx-outline">
      {data.slides.length === 0 ? (
        <div className="pv-notice">{t('s22b.office.emptySlides')}</div>
      ) : (
        <div className="pv-pptx-list">
          {data.slides.map((slide) => (
            <section
              key={slide.index}
              className="pv-pptx-slide"
              data-testid="preview-pptx-slide"
              data-slide={slide.index}
            >
              <header className="pv-pptx-slide-head">
                <span className="files-badge">{t('s22b.office.slideNumber', { num: slide.index })}</span>
                <h3 className="pv-pptx-slide-title">{slide.title}</h3>
              </header>
              {slide.body.length > 0 && (
                <ul className="pv-pptx-bullets">
                  {slide.body.map((line, li) => (
                    <li key={li}>{line}</li>
                  ))}
                </ul>
              )}
              {slide.notes && (
                <div className="pv-pptx-notes" data-testid="preview-pptx-notes">
                  <div className="pv-pptx-notes-label">{t('s22b.office.speakerNotes')}</div>
                  <div>{slide.notes}</div>
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
