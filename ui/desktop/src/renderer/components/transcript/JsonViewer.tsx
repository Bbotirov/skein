import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, ChevronRight, Copy } from 'lucide-react';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

const LONG = 160;

function Scalar({ value }: { value: Exclude<Json, Json[] | { [k: string]: Json }> }) {
  const [expanded, setExpanded] = useState(false);
  if (value === null) return <span className="jv-null">null</span>;
  if (typeof value === 'boolean') return <span className="jv-bool">{String(value)}</span>;
  if (typeof value === 'number') return <span className="jv-num">{value}</span>;
  const multi = value.includes('\n');
  const long = value.length > LONG;
  if (!multi && !long) return <span className="jv-str">"{value}"</span>;
  if (multi && (expanded || !long)) return <pre className="jv-str jv-block">{value}</pre>;
  return (
    <span className="jv-str">
      "{expanded ? value : `${value.slice(0, LONG).replace(/\n/g, '⏎')}…`}"
      <button type="button" className="jv-more" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
        {expanded ? '−' : `+${value.length - LONG}`}
      </button>
    </span>
  );
}

function Node({ name, value, depth }: { name?: string; value: Json; depth: number }) {
  const isArr = Array.isArray(value);
  const isObj = value !== null && typeof value === 'object';
  const [open, setOpen] = useState(depth < 2);
  const label = name !== undefined ? <span className="jv-key">{name}: </span> : null;
  if (!isObj) {
    return (
      <div className="jv-row" style={{ paddingLeft: depth * 12 }}>
        {label}
        <Scalar value={value as Exclude<Json, Json[] | { [k: string]: Json }>} />
      </div>
    );
  }
  const entries: Array<[string, Json]> = isArr ? (value as Json[]).map((v, i) => [String(i), v]) : Object.entries(value as Record<string, Json>);
  const summary = isArr ? `[${entries.length}]` : `{${entries.length}}`;
  return (
    <div>
      <button
        type="button"
        className="jv-row jv-toggle"
        style={{ paddingLeft: depth * 12 }}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        {label}
        <span className="jv-summary">{summary}</span>
      </button>
      {open && entries.map(([k, v]) => <Node key={k} name={isArr ? undefined : k} value={v} depth={depth + 1} />)}
    </div>
  );
}

/** S25-J: a tool's input as a collapsible tree instead of one long JSON line (copy gives the pretty JSON). */
export function JsonViewer({ value, testId }: { value: unknown; testId?: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const json = JSON.parse(JSON.stringify(value ?? null)) as Json;
  const pretty = JSON.stringify(json, null, 2);
  return (
    <div className="jv" data-testid={testId} role="group" aria-label={t('s25.json.label')}>
      <button
        type="button"
        className="jv-copy"
        aria-label={t('s25.json.copy')}
        title={t('s25.json.copy')}
        onClick={() => {
          void navigator.clipboard.writeText(pretty);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1200);
        }}
      >
        {copied ? <Check size={11} /> : <Copy size={11} />}
      </button>
      {json !== null && typeof json === 'object' && !Array.isArray(json)
        ? Object.entries(json).map(([k, v]) => <Node key={k} name={k} value={v} depth={0} />)
        : <Node value={json} depth={0} />}
    </div>
  );
}
