import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n';
import type { UsageAggregateRow, UsagePrice, UsageRange, UsageReport } from '../../shared/usage';
import { useAppStore } from '../store/appStore';
import { cardStyle, sectionTitleStyle } from './SettingsPrimitives';

const RANGES: Array<{ id: UsageRange; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'all', label: 'All time' },
];

const fmtInt = (n: number) => n.toLocaleString(i18n.language);
const fmtCost = (n: number | null) => (n === null ? '—' : `$${n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(2)}`);
const fmtDuration = (ms: number) => {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
};

type TotalTile = { id: string; label: string; value: string };

const tileStyle: React.CSSProperties = {
  ...cardStyle,
  padding: '12px 14px',
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  minWidth: 0,
};

const cellStyle: React.CSSProperties = { padding: '7px 10px', fontSize: 12.5, textAlign: 'right', whiteSpace: 'nowrap' };

const AggregateTable: React.FC<{ title: string; rows: UsageAggregateRow[]; testId: string; showCost: boolean }> = ({
  title,
  rows,
  testId,
  showCost,
}) => (
  <div>
    <div style={sectionTitleStyle}>{title}</div>
    <div style={{ ...cardStyle, padding: 0, overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }} data-testid={testId}>
        <thead>
          <tr style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border-subtle)' }}>
            <th style={{ ...cellStyle, textAlign: 'left' }}>{i18n.t('s24i.usageSettingsPanel.name')}</th>
            <th style={cellStyle}>{i18n.t('s24i.usageSettingsPanel.turns')}</th>
            <th style={cellStyle}>{i18n.t('s24i.usageSettingsPanel.input')}</th>
            <th style={cellStyle}>{i18n.t('s24i.usageSettingsPanel.output')}</th>
            <th style={cellStyle}>{i18n.t('s24i.usageSettingsPanel.time')}</th>
            {showCost && <th style={cellStyle}>{i18n.t('s24i.usageSettingsPanel.cost')}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={showCost ? 6 : 5} style={{ ...cellStyle, textAlign: 'center', color: 'var(--text-muted)' }}>
                No turns in this range
              </td>
            </tr>
          )}
          {rows.map((r) => (
            <tr key={r.key} data-testid={`${testId}-row`} style={{ borderTop: '1px solid var(--border-subtle)' }}>
              <td
                style={{ ...cellStyle, textAlign: 'left', maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis' }}
                title={r.label}
              >
                {r.label}
              </td>
              <td style={cellStyle}>{fmtInt(r.turns)}</td>
              <td style={cellStyle}>{fmtInt(r.inputTokens)}</td>
              <td style={cellStyle}>{fmtInt(r.outputTokens)}</td>
              <td style={cellStyle}>{fmtDuration(r.durationMs)}</td>
              {showCost && <td style={cellStyle}>{fmtCost(r.costUsd)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </div>
);

const PriceEditor: React.FC<{
  modelKey: string;
  price: UsagePrice | undefined;
  onSave: (price: UsagePrice | null) => Promise<void>;
}> = ({ modelKey, price, onSave }) => {
  const [input, setInput] = useState(price ? String(price.inputPerMTok) : '');
  const [output, setOutput] = useState(price ? String(price.outputPerMTok) : '');
  useEffect(() => {
    setInput(price ? String(price.inputPerMTok) : '');
    setOutput(price ? String(price.outputPerMTok) : '');
  }, [price]);
  const inValue = Number(input);
  const outValue = Number(output);
  const valid = input.trim() !== '' && output.trim() !== '' && inValue >= 0 && outValue >= 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderTop: '1px solid var(--border-subtle)' }}>
      <div style={{ flex: 1, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis' }} title={modelKey}>
        {modelKey}
      </div>
      <input
        className="qv-input"
        style={{ width: 90 }}
        inputMode="decimal"
        placeholder="in $/1M"
        aria-label={`Input price for ${modelKey}`}
        data-testid={`usage-price-in-${modelKey}`}
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      <input
        className="qv-input"
        style={{ width: 90 }}
        inputMode="decimal"
        placeholder="out $/1M"
        aria-label={`Output price for ${modelKey}`}
        data-testid={`usage-price-out-${modelKey}`}
        value={output}
        onChange={(e) => setOutput(e.target.value)}
      />
      <button
        type="button"
        className="qv-btn qv-btn-accent"
        disabled={!valid}
        data-testid={`usage-price-save-${modelKey}`}
        onClick={() => void onSave({ inputPerMTok: inValue, outputPerMTok: outValue })}
      >
        Save
      </button>
      {price && (
        <button type="button" className="qv-btn" onClick={() => void onSave(null)}>
          Clear
        </button>
      )}
    </div>
  );
};

export const UsageSettingsPanel: React.FC = () => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const [range, setRange] = useState<UsageRange>('30d');
  const [model, setModel] = useState('');
  const [report, setReport] = useState<UsageReport | null>(null);

  const reload = useCallback(async () => {
    try {
      setReport(await window.qoder.usage.report({ range, ...(model ? { model } : {}) }));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  }, [range, model, pushToast]);

  useEffect(() => {
    void reload();
    return window.qoder.usage.onChanged(() => void reload());
  }, [reload]);

  const savePrice = async (modelKey: string, price: UsagePrice | null) => {
    try {
      await window.qoder.usage.setPrice(modelKey, price);
      pushToast(price ? `Price saved for ${modelKey}` : `Price cleared for ${modelKey}`, 'success');
      await reload();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const totals = report?.totals;
  const showCost = Boolean(totals && totals.pricedTurns > 0);
  const tiles: TotalTile[] = totals
    ? [
        { id: 'turns', label: 'Turns', value: fmtInt(totals.turns) },
        { id: 'input', label: 'Input tokens', value: fmtInt(totals.inputTokens) },
        { id: 'output', label: 'Output tokens', value: fmtInt(totals.outputTokens) },
        { id: 'time', label: 'Model time', value: fmtDuration(totals.durationMs) },
        ...(showCost
          ? [
              {
                id: 'cost',
                label: totals.pricedTurns < totals.turns ? `Cost (${totals.pricedTurns}/${totals.turns} priced)` : 'Cost',
                value: fmtCost(totals.costUsd),
              },
            ]
          : []),
      ]
    : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }} data-testid="settings-page-usage">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.usage')}</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          <select
            className="qv-select"
            aria-label={t('s24i.usageSettingsPanel.range')}
            data-testid="usage-range"
            value={range}
            onChange={(e) => setRange(e.target.value as UsageRange)}
          >
            {RANGES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
          <select
            className="qv-select"
            aria-label={t('s24i.usageSettingsPanel.model')}
            data-testid="usage-model"
            value={model}
            onChange={(e) => setModel(e.target.value)}
          >
            <option value="">{t('s24i.usageSettingsPanel.allModels')}</option>
            {report?.models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
        {tiles.map((tile) => (
          <div key={tile.id} style={tileStyle} data-testid={`usage-total-${tile.id}`}>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{tile.label}</span>
            <span style={{ fontSize: 22, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{tile.value}</span>
          </div>
        ))}
      </div>
      {report && !showCost && (
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: -10 }}>
          Cost is shown only after you set a price for a model below.
        </div>
      )}

      {report && (
        <>
          <AggregateTable title={t('s24i.usageSettingsPanel.byDay')} rows={report.byDay} testId="usage-by-day" showCost={showCost} />
          <AggregateTable title={t('s24i.usageSettingsPanel.byModel')} rows={report.byModel} testId="usage-by-model" showCost={showCost} />
          <AggregateTable title={t('s24i.usageSettingsPanel.byTask')} rows={report.bySession} testId="usage-by-session" showCost={showCost} />
          <div>
            <div style={sectionTitleStyle}>Prices (USD per 1M tokens)</div>
            <div style={{ ...cardStyle, padding: 0 }}>
              {report.models.length === 0 ? (
                <div style={{ padding: 14, fontSize: 12.5, color: 'var(--text-muted)' }}>
                  Models appear here after their first turn.
                </div>
              ) : (
                report.models.map((m) => (
                  <PriceEditor key={m} modelKey={m} price={report.prices[m]} onSave={(p) => savePrice(m, p)} />
                ))
              )}
            </div>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Stored in {report.filePath}</div>
        </>
      )}
    </div>
  );
};
