/** S25-J: numbers, money and durations in the UI language (ru: "1 234,5", "0,12 $"; en: "1,234.5", "$0.12"). */
export function fmtInt(n: number, lng: string): string {
  return new Intl.NumberFormat(lng, { maximumFractionDigits: 0 }).format(n);
}

export function fmtCompact(n: number, lng: string): string {
  return new Intl.NumberFormat(lng, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

export function fmtUsd(n: number | null, lng: string): string {
  if (n === null) return '—';
  const digits = n > 0 && n < 0.01 ? 4 : 2;
  return new Intl.NumberFormat(lng, { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
}

export function fmtDuration(ms: number, lng: string): string {
  const unit = (value: number, u: 'second' | 'minute' | 'hour') =>
    new Intl.NumberFormat(lng, { style: 'unit', unit: u, unitDisplay: 'narrow' }).format(value);
  const s = Math.round(ms / 1000);
  if (s < 60) return unit(s, 'second');
  const m = Math.floor(s / 60);
  return m < 60 ? `${unit(m, 'minute')} ${unit(s % 60, 'second')}` : `${unit(Math.floor(m / 60), 'hour')} ${unit(m % 60, 'minute')}`;
}

/** "2026-12-13" → "13 дек." / "Dec 13" */
export function fmtDay(isoDay: string, lng: string): string {
  const d = new Date(`${isoDay}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDay;
  return new Intl.DateTimeFormat(lng, { day: 'numeric', month: 'short' }).format(d);
}
