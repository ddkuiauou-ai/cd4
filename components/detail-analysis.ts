import { businessChangePercent, compareBusinessValues, isBusinessDay, subtractBusinessValues, summarizeBusinessWindow } from '@/lib/business-analysis';
import { detailAnnualRows, periodMeans, selectDetailRange, sourceValue } from '@/lib/detail-presentation';
import { comparisonHistory } from '@/lib/detail-reading';
import { csvCoverage } from '@/lib/csv/detail';
import { securityValue, valuationReference } from './detail-investor-records';
import type { DetailAnalysis, DetailSurfaceProps } from './detail-surface';

const single = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

export function priceObservations(rows: Record<string, unknown>[]) {
  return rows.flatMap(row => typeof row.date === 'string' && isBusinessDay(row.date) && sourceValue(row.close) != null
    ? [{ date: row.date, value: sourceValue(row.close) }] : []).sort((left, right) => left.date.localeCompare(right.date));
}

function previousTradeDate(prices: Record<string, unknown>[], day: string) {
  let previous: string | null = null;
  for (const row of prices) {
    const date = row.date;
    if (typeof date === 'string' && date < day && (!previous || date > previous)
      && isBusinessDay(date) && compareBusinessValues(sourceValue(row.officialClose ?? row.close), 0) != null) previous = date;
  }
  return previous;
}

type DetailAnalysisInput = Pick<DetailSurfaceProps, 'security' | 'company' | 'history' | 'metric' | 'companyPage' | 'search'>
  & Partial<Pick<DetailSurfaceProps, 'basic' | 'sourceHistory' | 'prices' | 'shareEvents'>>;

export function prepareDetailAnalysis({ security, company, history, metric, companyPage = false, basic, search, shareEvents, sourceHistory = [], prices = [] }: DetailAnalysisInput): DetailAnalysis {
  const snapshot = companyPage
    ? { value: company?.state === 'published' ? company.totalMarketcap : null, date: company?.totalMarketcapDate ?? null }
    : securityValue(security, metric);
  const publication = companyPage ? company?.publication : security?.publication;
  const start = single(search.start), end = single(search.end);
  const invalid = !validRange(start, end);
  const comparable = metric === 'marketcap' || !shareEvents && metric !== 'per'
    ? history : comparisonHistory(metric, history, [], shareEvents).rows;
  const selected = invalid ? [] : selectDetailRange(comparable, start, end);
  const analysisEnd = validRange(start, end) && end || (security?.historicalPeriod ? history.at(-1)?.date : publication?.asOf) || history.at(-1)?.date || '';
  const snapshotObservation = snapshot.value == null ? null : history.find(row => row.date === snapshot.date && compareBusinessValues(row.value, snapshot.value) === 0);
  const priorObservation = snapshotObservation ? history.findLast(row => row.date < snapshotObservation.date && row.value != null) ?? null : null;
  const sameCoverage = !companyPage || snapshotObservation && priorObservation && JSON.stringify([...(snapshotObservation.observedSecurityIds ?? [])].sort()) === JSON.stringify([...(priorObservation.observedSecurityIds ?? [])].sort());
  const priceRows = metric === 'marketcap' ? priceObservations(prices) : [];
  const hasHistory = history.some(row => row.value != null);
  // Partial company observations still drive like-for-like comparisons, but
  // the CSV leaves their total blank. They cannot establish a metric dataset.
  const hasCsvValue = companyPage ? history.some(row => row.value != null && !row.partial) : hasHistory;
  const priceAnnual = metric === 'marketcap' ? detailAnnualRows(invalid ? [] : selectDetailRange(priceRows, start, end)) : undefined;
  const price = securityValue(security, 'price');
  const priorIsPreviousTrade = !basic && !companyPage && (metric === 'per' || metric === 'pbr' || metric === 'div' || metric === 'dps')
    && !!priorObservation && !!snapshot.date && snapshot.date === price.date && price.value != null
    && prices.some(row => row.date === price.date && compareBusinessValues(sourceValue(row.officialClose ?? row.close), price.value) === 0)
    && previousTradeDate(prices, snapshot.date) === priorObservation.date;
  return {
    analysisEnd, summary: summarizeBusinessWindow(selected), means: periodMeans(selected, analysisEnd),
    priorObservation: priorObservation ? { date: priorObservation.date, value: priorObservation.value } : null,
    priorIsPreviousTrade,
    snapshotChange: priorObservation && sameCoverage ? businessChangePercent(priorObservation.value, snapshot.value) : null,
    snapshotDifference: priorObservation && sameCoverage ? subtractBusinessValues(snapshot.value, priorObservation.value) : null,
    priorValueSign: priorObservation ? compareBusinessValues(priorObservation.value, 0) : null,
    snapshotComparisonReason: snapshot.value == null ? null : !snapshotObservation ? '현재값과 같은 날짜·값의 이력이 없어 비교할 수 없습니다.'
      : !priorObservation ? '이전 제공 이력이 없어 비교할 수 없습니다.'
      : !sameCoverage ? '관측 종목 구성이 달라 이전 이력과의 비교를 표시하지 않습니다.' : null,
    annualRows: detailAnnualRows(selected, metric), hasHistory, historyEnd: history.at(-1)?.date,
    historyCsv: hasCsvValue ? csvCoverage(sourceHistory) : undefined,
    priceCsv: security && priceRows.length ? csvCoverage(prices) : undefined,
    previousValuation: !companyPage && !basic && (metric === 'per' || metric === 'pbr'
      || (metric === 'eps' || metric === 'bps' || metric === 'dps' || metric === 'div') && !security?.historicalPeriod)
      ? valuationReference({ metric, currentDate: snapshot.date, sourceHistory, prices }) : undefined,
    priceAnnual,
  };
}

export function validRange(start?: string, end?: string) {
  return !(start && !isBusinessDay(start) || end && !isBusinessDay(end) || start && end && start > end);
}
