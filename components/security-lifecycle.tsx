import { ChevronDown } from 'lucide-react';
import { lifecycleTimeline, orderListingPeriods, type SecurityListingPeriod, type SecurityLifecycleEvent } from '@/lib/security-lifecycle';
import type { DetailSearch } from './detail-surface';
import { MarketcapRangeLink } from './marketcap-chart-range';
import styles from './security-lifecycle.module.css';

export const listingHistoryId = 'listing-history';
export const listingHistoryAnchor = `#${listingHistoryId}`;
export const listingPeriodLabel = '상장 기간 선택';

export function canSwitchListingPeriod(periods: readonly SecurityListingPeriod[]) {
  return periods.length > 1;
}

function ListingPeriodDates({ period }: { period: SecurityListingPeriod }) {
  const { listingDate, delistingDate } = period;
  return <><time dateTime={listingDate}>{listingDate}</time>{' ~ '}
    {delistingDate ? <time dateTime={delistingDate}>{delistingDate}</time> : '현재'}
  </>;
}

export function SecurityListingPeriods({ periods, selectedPeriodId, marketcapPath, search }: {
  periods: readonly SecurityListingPeriod[];
  selectedPeriodId?: string;
  marketcapPath: string;
  search: DetailSearch;
}) {
  const [firstPeriod] = periods;
  if (!firstPeriod) return null;

  if (!canSwitchListingPeriod(periods)) {
    const identity = [firstPeriod.displayName, firstPeriod.displayExchange].filter(Boolean).join(' · ');
    return <p className={styles.periodSummary}>
      <span className={styles.periodLabel}>상장 기간</span>
      <span className={styles.periodDates}><ListingPeriodDates period={firstPeriod} /></span>
      {identity && <span className={styles.periodIdentity}>{identity}</span>}
    </p>;
  }

  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (key !== 'period' && first != null) query.set(key, first);
  }

  function periodHref(periodId: string) {
    const params = new URLSearchParams(query);
    params.set('period', periodId);
    return `${marketcapPath}?${params}${listingHistoryAnchor}`;
  }

  return <>
    <p className="mt-1 text-xs text-muted-foreground">지표와 차트는 선택한 상장 기간 안의 자료만 표시합니다.</p>
    <nav aria-label={listingPeriodLabel} className="mt-3 flex flex-wrap gap-2">
      {orderListingPeriods(periods).map((period, index) => {
        const selected = period.periodId === selectedPeriodId;
        return <MarketcapRangeLink key={period.periodId} prefetch={false} href={periodHref(period.periodId)}
          aria-current={selected ? 'page' : undefined}
          className={`min-h-10 rounded border px-3 py-2 text-sm ${selected ? 'border-primary bg-muted font-semibold' : 'border-border'}`}>
          {index + 1}차 상장{period.displayName ? ` (${period.displayName})` : ''}{period.displayExchange ? ` · ${period.displayExchange}` : ''} · <ListingPeriodDates period={period} />
        </MarketcapRangeLink>;
      })}
    </nav>
  </>;
}

export function SecurityListingTimeline({ periods, events }: {
  periods: readonly SecurityListingPeriod[];
  events: readonly SecurityLifecycleEvent[];
}) {
  return <details className={styles.timeline}>
    <summary className={styles.timelineToggle}>
      전체 연혁 보기
      <ChevronDown size={16} aria-hidden="true" />
    </summary>
    <ol className={styles.timelineList}>
      {lifecycleTimeline(periods, events).map(item => <li className={styles.entry} key={item.id}>
        {item.date
          ? <time dateTime={item.date} className={styles.entryDate}>{item.dateLabel}</time>
          : <span className={styles.entryDate}>{item.dateLabel}</span>}
        <div className={styles.entryContent}>
          <strong>{item.label}</strong>
          <p>{item.detail}</p>
          {item.sourceRefs.length > 0 && <details className={styles.sources}>
            <summary>조회 출처</summary>
            {item.sourceRefs.map(source => <p key={source}>{source}</p>)}
          </details>}
        </div>
      </li>)}
    </ol>
    <p className={styles.timelineNote}>명단으로 판단한 상장·상장폐지 날짜는 관측 경계입니다. 이름 변경일의 정확도는 연혁에 표시합니다.</p>
  </details>;
}
