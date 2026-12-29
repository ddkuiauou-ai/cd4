"use client";
import dynamic from 'next/dynamic';
import { useMemo, type ReactNode } from 'react';
import type { DetailCompanyData } from './detail-types';
import { ChartWhenVisible } from './detail-chart-visibility';
import { StaticTrendLine } from './static-detail-trend';
import { DetailChartSkeleton } from './detail-record-skeleton';
import { DetailCompanyHistoryObservation } from './detail-company-history-observation';
import { createMarketcapSeries, marketcapDateAxis, type MarketcapChartPoint } from '@/lib/chart-selection';
import { earlierDate, type DetailObservation } from '@/lib/detail-presentation';
import { projectBusinessChartRows, businessChartAxisValue, formatBusinessValue, formatCompactBusinessValue, formatMarketcapAmount, type BusinessValue } from '@/lib/business-analysis';
import { isMarketcapMonthly, lastMonthlyObservations, marketcapPeriodMonths } from './detail-chart-observations';
import styles from './detail-chart.module.css';
import { useReading, DateMarks } from './detail-reading';
import { MarketcapRangeControls, useMarketcapChartRange } from './marketcap-chart-range';

const ChartMarketcap = dynamic(() => import('./chart-marketcap'));
export const ChartPieMarketcap = dynamic(() => import('./chart-pie-marketcap'));

const hasCoverage = (row: { observedCount?: number; targetCount?: number }): row is { observedCount: number; targetCount: number } =>
  Number.isInteger(row.observedCount) && Number.isInteger(row.targetCount);

export type RegisteredMarketcapDisplay = {
  minimum: BusinessValue;
  maximum: BusinessValue;
  dateTicks?: string[];
  formatDate: (date: string) => string;
  renderObservation: (date: string) => ReactNode;
  annotation?: { date: string; plot: number; label: string };
};

export function InteractiveChartSection({ companyMarketcapData, rows, selectedLabel, selectedSecurityId, start, end, initialRange, staticPreview }: {
  companyMarketcapData: DetailCompanyData;
  rows: DetailObservation[];
  selectedLabel: string;
  selectedSecurityId?: string;
  start?: string;
  end?: string;
  initialRange?: string;
  staticPreview?: boolean;
}) {
  const { period, select } = useMarketcapChartRange('capRange', initialRange);
  const reading = useReading();
  const customRange = Boolean(start || end);
  const monthly = !customRange && !reading?.shortHistory && (isMarketcapMonthly(period) || Boolean(reading && period === 'all'));
  const memberSeries = useMemo(() => createMarketcapSeries(companyMarketcapData?.securities ?? []), [companyMarketcapData]);
  const single = memberSeries.length < 2 || Boolean(selectedSecurityId && !memberSeries.some(item => item.securityId === selectedSecurityId));
  const series = single ? [] : memberSeries;
  const totalSeriesLabel = single ? selectedLabel : '기업 합산';
  const activeSecurityId = single ? undefined : selectedSecurityId;
  const input = single ? rows.map(row => ({
    date: row.date, totalMarketcap: !row.state || row.state === 'provided' ? row.value : null,
    securitiesBreakdown: {} as Record<string, BusinessValue>, observedCount: undefined, targetCount: undefined,
  })) : companyMarketcapData?.aggregatedHistory ?? [];
  const all = [...input].sort((a,b) => a.date.localeCompare(b.date));
  const last = reading?.end || end || all.at(-1)?.date || '';
  const cutoff = reading?.start || start || (!customRange && marketcapPeriodMonths[period] ? earlierDate(last, marketcapPeriodMonths[period]) : '');
  const selected = all.filter(row => (!cutoff || row.date >= cutoff) && (!last || row.date <= last));
  const monthlyDates = monthly ? new Set([...lastMonthlyObservations(selected.map(row => ({ date: row.date, value: row.totalMarketcap }))).values()]
    .map(row => row.date)) : null;
  const history = monthlyDates ? selected.filter(row => monthlyDates.has(row.date)) : selected;
  const controls = !reading && all.length > 0 && !customRange && <MarketcapRangeControls label="시가총액 차트 범위" period={period} select={select} />;
  if (!history.length) return <div>{controls}<p className={styles.empty} role="status">표시할 시가총액 관측이 없습니다.</p></div>;
  if (history.length === 1 && companyMarketcapData && !single) return <div>{controls}
    <DetailCompanyHistoryObservation data={companyMarketcapData} observation={history[0] as typeof companyMarketcapData.aggregatedHistory[number]} count={1} selectedSecurityId={selectedSecurityId} />
  </div>;

  const keys = ['총합계', ...series.map(item => item.key)];
  const partialRow = (row: typeof history[number]) => hasCoverage(row) && row.observedCount < row.targetCount;
  const observations = history.flatMap(row => [partialRow(row) ? null : row.totalMarketcap, ...series.map(item => row.securitiesBreakdown[item.securityId] ?? null)]
    .map(value => ({ date: row.date, value })));
  const domain = projectBusinessChartRows(observations);
  const points: MarketcapChartPoint[] = history.map((row, index) => ({ date: row.date,
    ...Object.fromEntries(keys.map((key, column) => [key, domain.rows[index * keys.length + column].plot])),
  }));
  const observationsByDate = new Map(history.map(row => [row.date, row]));
  const firstDate = history[0].date;
  const lastDate = history.at(-1)!.date;
  const activeKey = series.find(item => item.securityId === activeSecurityId)?.key ?? '총합계';
  const activeIndex = keys.indexOf(activeKey);
  const lastActive = points.findLastIndex(row => row[activeKey] != null);
  const activeObservation = lastActive < 0 ? undefined : observations[lastActive * keys.length + activeIndex];
  const registeredHistory: RegisteredMarketcapDisplay = {
    minimum: domain.min,
    maximum: domain.max,
    ...marketcapDateAxis(history.map(row => row.date)),
    ...(monthly ? { formatDate: (date: string) => date.slice(0, 7).replace('-', '.') } : {}),
    annotation: activeObservation ? { date: activeObservation.date, plot: Number(points[lastActive][activeKey]),
      label: `${selectedLabel} ${formatMarketcapAmount(activeObservation.value)}` } : undefined,
    renderObservation: date => {
      const row = observationsByDate.get(date);
      if (!row) return null;
      const values = [
        { key: '총합계', label: partialRow(row) ? '등록 종목 부분합' : totalSeriesLabel, value: row.totalMarketcap, selected: !activeSecurityId },
        ...series.map(item => ({ key: item.key, label: item.label, value: row.securitiesBreakdown[item.securityId], selected: item.securityId === selectedSecurityId })),
      ];
      return <div className={styles.marketcapTooltip} role="status">
        <time dateTime={date}>{date}</time>
        {hasCoverage(row) && <p>{row.observedCount}/{row.targetCount}개 종목 관측{row.observedCount > 0 && row.observedCount < row.targetCount ? ' · 부분 관측' : ''}</p>}
        <dl>{values.map(({ key, label, value, selected }) => <div key={key} aria-current={selected ? true : undefined}>
          <dt>{label}</dt><dd>{value == null ? '미관측' : `${formatBusinessValue(value)}원`}</dd>
        </div>)}</dl>
      </div>;
    },
  };
  const partial = history.filter(row => hasCoverage(row) && row.observedCount > 0 && row.observedCount < row.targetCount).length;
  const missing = history.filter(row => row.totalMarketcap == null && series.every(item => row.securitiesBreakdown[item.securityId] == null)).length;
  return <div className={styles.history}>
    {controls}
    {domain.min == null ? <p className={styles.empty} role="status">표시할 시가총액 관측이 없습니다.</p> : <figure className={styles.figure}>
      <p className={styles.caption}>단위 원{monthly && ' · 월별 마지막 관측'}{!single && ' · 등록 종목 합계는 날짜별 관측값의 합계'}</p>
      <div role="group" aria-label="등록 시가총액 차트. 좌우 방향키로 관측값을 확인할 수 있습니다.">
        <ChartWhenVisible loadingLabel="시가총액 차트 준비 중" fallback={staticPreview && lastActive >= 0
          ? <StaticTrendLine className={styles.registeredComparisonPlot} label={selectedLabel + ' 시가총액'}
              points={points.map(point => ({ plot: typeof point[activeKey] === 'number' ? Number(point[activeKey]) : null }))} />
          : <DetailChartSkeleton variant="marketcap" marketcapScope="comparison" label="시가총액 차트" plotOnly />}>
          <ChartMarketcap data={points} format="formatNumber" formatTooltip="formatNumberTooltip" series={series} selectedSecurityId={activeSecurityId}
            totalLabel={totalSeriesLabel} registeredHistory={registeredHistory}
            axisFormat={value => formatCompactBusinessValue(businessChartAxisValue(domain.min, domain.max, value))} />
        </ChartWhenVisible>
      </div>
      {reading && <DateMarks rows={rows} metric="marketcap" />}
      {activeObservation && <p className={styles.marketcapReadout}><time dateTime={activeObservation.date}>{activeObservation.date}</time>
        <span>{selectedLabel}</span><strong>{formatMarketcapAmount(activeObservation.value)}</strong></p>}
      <figcaption className={styles.caption}>{firstDate} ~ {lastDate} · {(history.length - missing).toLocaleString('ko-KR')}일 관측
        {partial > 0 && ` · 부분 관측 ${partial.toLocaleString('ko-KR')}일`}{missing > 0 && ` · 미관측 ${missing.toLocaleString('ko-KR')}일`}
      </figcaption>
    </figure>}
  </div>;
}
