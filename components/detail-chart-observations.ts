import { compareBusinessValues, isBusinessDay } from '@/lib/business-analysis';
import type { DetailObservation } from '@/lib/detail-presentation';

export const marketcapPeriods = [['3M', '최근 3개월'], ['1Y', '1년'], ['3Y', '3년'], ['5Y', '5년'], ['10Y', '10년'], ['20Y', '20년'], ['all', '전체']];
export const marketcapPeriodMonths: Record<string, number> = { '3M': 3, '1Y': 12, '3Y': 36, '5Y': 60, '10Y': 120, '20Y': 240 };
export const isMarketcapMonthly = (period: string) => period !== '3M' && period !== 'all';

export function getMarketcapPeriod(value: string | null | undefined) {
  return marketcapPeriods.find(([id]) => id === value)?.[0];
}

export function withMarketcapChartRanges(source: URL, href?: string) {
  const target = new URL(href ?? source.href, source);
  for (const key of ['capRange', 'priceRange']) {
    const value = getMarketcapPeriod(source.searchParams.get(key));
    if (value) target.searchParams.set(key, value);
    else target.searchParams.delete(key);
  }
  const date = source.searchParams.get('observation');
  if (date && isBusinessDay(date)) target.searchParams.set('observation', date);
  return target;
}

export function lastMonthlyObservations(rows: readonly DetailObservation[]) {
  const months = new Map<string, DetailObservation>();
  for (const row of rows) {
    if (!isBusinessDay(row.date)) continue;
    const month = row.date.slice(0, 7);
    const prior = months.get(month);
    const provided = (!row.state || row.state === 'provided') && compareBusinessValues(row.value, 0) != null;
    if (prior?.value != null && (!provided || prior.date >= row.date)) continue;
    if (!provided && prior && prior.date >= row.date) continue;
    months.set(month, provided ? row : { ...row, value: null });
  }
  return months;
}

export function chartMonths(first?: string, last?: string) {
  if (!first || !last) return [];
  const monthNumber = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
  const start = monthNumber(first);
  return Array.from({ length: monthNumber(last) - start + 1 }, (_, index) => {
    const month = start + index;
    return `${String(Math.floor(month / 12)).padStart(4, '0')}-${String(month % 12 + 1).padStart(2, '0')}`;
  });
}

/** Keep gaps in the same calendar months in the first HTML and in the interactive chart. */
export function monthlyDetailPoints(rows: readonly DetailObservation[]) {
  const byMonth = lastMonthlyObservations(rows);
  const months = [...byMonth.keys()].sort();
  return chartMonths(months[0], months.at(-1)).map(month => byMonth.get(month) ?? { date: month + '-01', value: null });
}

export type DetailTrendPreview = {
  points: [string, DetailObservation['value']][];
  sourceCount: number;
};
