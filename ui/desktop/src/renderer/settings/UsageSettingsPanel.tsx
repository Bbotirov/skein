import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n';
import type { UsageAggregateRow, UsagePrice, UsageRange, UsageReport } from '../../shared/usage';
import { useAppStore } from '../store/appStore';
import { cardStyle, sectionTitleStyle } from './SettingsPrimitives';
import { Select } from '../components/ui/Select';
import { fmtDay, fmtDuration as fmtDurationL, fmtInt as fmtIntL, fmtUsd } from '../utils/numberFormat';

const RANGES: UsageRange[] = ['today', '7d', '30d', 'all'];

const lng = () => i18n.language || 'en';
const fmtInt = (n: number) => fmtIntL(n, lng());
const fmtCost = (n: number | null) => fmtUsd(n, lng());
const fmtDuration = (ms: number) => fmtDurationL(ms, lng());

/** S25-J: tokens per day (input + output stacked), oldest on the left; the table below has the exact numbers. */
const UsageChart: React.FC<{ rows: UsageAggregateRow[] }> = ({ rows }) => {
  const { t } = useTranslation();
  const days = [...rows].sort((a, b) => a.key.localeCompare(b.key)).slice(-30);
  if (days.length === 0) return null;
  const max = Math.max(1, ...days.map((d) => d.inputTokens + d.outputTokens));
  const W = 640;
  const H = days.some((d) => d.inputTokens + d.outputTokens > 0) ? 120 : 24;
  const gap = 4;
  const bw = Math.max(4, Math.min(28, (W - gap * (days.length - 1)) / days.length));
  const total = days.reduce((a, d) => a + d.inputTokens + d.outputTokens, 0);
  return (
    <div>
      <div style={{ ...sectionTitleStyle, display: 'flex', justifyContent: 'space-between' }}>
        <span>{t('s25.usage.chartTitle')}</span>
        <span style={{ display: 'inline-flex', gap: 12, fontWeight: 400, fontSize: 11.5 }}>
          <span><span className="usage-swatch usage-swatch--in" /> {t('s25.usage.input')}</span>
          <span><span className="usage-swatch usage-swatch--out" /> {t('s25.usage.output')}</span>
        </span>
      </div>
      <div style={{ ...cardStyle, padding: '12px 0 8px' }}>
        <svg
          data-testid="usage-chart"
          data-days={days.length}
          role="img"
          aria-label={t('s25.usage.chartLabel', { days: days.length, tokens: fmtInt(total) })}
          viewBox={`0 0 ${W} ${H + 18}`}
          style={{ display: 'block', width: '100%', height: 'auto' }}
        >
          {days.map((d, i) => {
            const x = i * (bw + gap);
            const inH = (d.inputTokens / max) * H;
            const outH = (d.outputTokens / max) * H;
            return (
              <g key={d.key} data-testid="usage-chart-bar">
                <title>{`${fmtDay(d.key, lng())}: ${fmtInt(d.inputTokens)} ${t('s25.usage.input')} · ${fmtInt(d.outputTokens)} ${t('s25.usage.output')}`}</title>
                <rect x={x} y={H - inH - outH} width={bw} height={Math.max(outH, d.outputTokens ? 1 : 0)} rx={2} className="usage-bar-out" />
                <rect x={x} y={H - inH} width={bw} height={Math.max(inH, d.inputTokens ? 1 : 0)} rx={2} className="usage-bar-in" />
                {(days.length <= 10 || i % Math.ceil(days.length / 8) === 0 || i === days.length - 1) && (
                  <text
                    x={i === 0 ? x : i === days.length - 1 && days.length > 10 ? x + bw : x + bw / 2}
                    y={H + 13}
                    textAnchor={i === 0 ? 'start' : i === days.length - 1 && days.length > 10 ? 'end' : 'middle'}
                    className="usage-chart-label">
                    {fmtDay(d.key, lng())}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

type TotalTile = { id: string; label: string; value: string };

const tileStyle: React.CSSProperties = {
  ...cardStyle,
  padding: '12px 0',
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  minWidth: 0,
};

const cellStyle: React.CSSProperties = { padding: '7px 0 7px 16px', fontSize: 12.5, textAlign: 'right', whiteSpace: 'nowrap' };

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
                {i18n.t('s25.usage.noTurns')}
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
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--border-subtle)' }}>
      <div style={{ flex: 1, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis' }} title={modelKey}>
        {modelKey}
      </div>
      <input
        className="qv-input"
        style={{ width: 90 }}
        inputMode="decimal"
        placeholder={i18n.t('s25.usage.priceInPlaceholder')}
        aria-label={i18n.t('s25.usage.priceInLabel', { model: modelKey })}
        data-testid={`usage-price-in-${modelKey}`}
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      <input
        className="qv-input"
        style={{ width: 90 }}
        inputMode="decimal"
        placeholder={i18n.t('s25.usage.priceOutPlaceholder')}
        aria-label={i18n.t('s25.usage.priceOutLabel', { model: modelKey })}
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
        {i18n.t('common.save')}
      </button>
      {price && (
        <button type="button" className="qv-btn" onClick={() => void onSave(null)}>
          {i18n.t('s25.usage.clear')}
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
      pushToast(t(price ? 's25.usage.priceSaved' : 's25.usage.priceCleared', { model: modelKey }), 'success');
      await reload();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const totals = report?.totals;
  const showCost = Boolean(totals && totals.pricedTurns > 0);
  const tiles: TotalTile[] = totals
    ? [
        { id: 'turns', label: t('s25.usage.turns'), value: fmtInt(totals.turns) },
        { id: 'input', label: t('s25.usage.inputTokens'), value: fmtInt(totals.inputTokens) },
        { id: 'output', label: t('s25.usage.outputTokens'), value: fmtInt(totals.outputTokens) },
        { id: 'time', label: t('s25.usage.modelTime'), value: fmtDuration(totals.durationMs) },
        ...(showCost
          ? [
              {
                id: 'cost',
                label: totals.pricedTurns < totals.turns ? t('s25.usage.costPartial', { priced: totals.pricedTurns, turns: totals.turns }) : t('s25.usage.cost'),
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
          <Select
            className="qv-select"
            aria-label={t('s24i.usageSettingsPanel.range')}
            data-testid="usage-range"
            value={range}
            onChange={(e) => setRange(e.target.value as UsageRange)}
          >
            {RANGES.map((r) => (
              <option key={r} value={r}>
                {t(`s25.usage.range.${r}`)}
              </option>
            ))}
          </Select>
          <Select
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
          </Select>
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
          {t('s25.usage.costHint')}
        </div>
      )}

      {report && (
        <>
          <UsageChart rows={report.byDay} />
          <AggregateTable title={t('s24i.usageSettingsPanel.byDay')} rows={report.byDay} testId="usage-by-day" showCost={showCost} />
          <AggregateTable title={t('s24i.usageSettingsPanel.byModel')} rows={report.byModel} testId="usage-by-model" showCost={showCost} />
          <AggregateTable title={t('s24i.usageSettingsPanel.byTask')} rows={report.bySession} testId="usage-by-session" showCost={showCost} />
          <div>
            <div style={sectionTitleStyle}>{t('s25.usage.prices')}</div>
            <div style={{ ...cardStyle, padding: 0 }}>
              {report.models.length === 0 ? (
                <div style={{ padding: '14px 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
                  {t('s25.usage.noModels')}
                </div>
              ) : (
                report.models.map((m) => (
                  <PriceEditor key={m} modelKey={m} price={report.prices[m]} onSave={(p) => savePrice(m, p)} />
                ))
              )}
            </div>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('s25.usage.storedIn', { path: report.filePath })}</div>
        </>
      )}
    </div>
  );
};
