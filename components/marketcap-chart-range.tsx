'use client';

import { SiteDocumentLink as Link } from '@/components/site-document-link';
import { isBusinessDay } from '@/lib/business-analysis';
import { useSyncExternalStore, type ComponentProps } from 'react';
import { getMarketcapPeriod, marketcapPeriods, withMarketcapChartRanges } from './detail-chart-observations';
import styles from './detail-chart.module.css';

type RangeKey = 'capRange' | 'priceRange';
const rangeEvent = 'detail-chart-range-change';

function subscribe(onChange: () => void) {
  window.addEventListener(rangeEvent, onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    window.removeEventListener(rangeEvent, onChange);
    window.removeEventListener('popstate', onChange);
  };
}

export function useObservationDate() {
  const date = useSyncExternalStore(subscribe, () => new URLSearchParams(window.location.search).get('observation') ?? '', () => '');
  return isBusinessDay(date) ? date : '';
}

export function selectObservation(date: string, reveal: boolean) {
  if (!isBusinessDay(date)) return;
  const url = new URL(window.location.href);
  if (reveal) url.searchParams.set('capRange', 'all');
  url.searchParams.set('observation', date);
  window.history.replaceState(window.history.state, '', url);
  window.dispatchEvent(new Event(rangeEvent));
}

export function useMarketcapChartRange(key: RangeKey, initial: string | undefined) {
  const fallback = key === 'capRange' ? '5Y' : '3M';
  const period = useSyncExternalStore(
    subscribe,
    () => getMarketcapPeriod(new URLSearchParams(window.location.search).get(key)) ?? fallback,
    () => getMarketcapPeriod(initial) ?? fallback,
  );
  function select(value: string, keepDate = false) {
    const url = new URL(window.location.href);
    if (key === 'capRange') {
      url.searchParams.delete('priceRange');
      if (!keepDate) url.searchParams.delete('observation');
    }
    if (value === fallback) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
    window.history.replaceState(window.history.state, '', url);
    window.dispatchEvent(new Event(rangeEvent));
  }
  return { period, select };
}

/** The destination owns its listing period, explicit date bounds and fragment.
 * Only the chart range follows the reader across metrics and share classes. */
export function useDetailChartHref() {
  const source = useSyncExternalStore<string | null>(subscribe, () => window.location.href, () => null);
  return (href: string) => {
    if (!source || !/^https?:/.test(source)) return href;
    const current = new URL(source);
    const target = withMarketcapChartRanges(current, href);
    if (target.origin !== current.origin || !/^\/(company|security)\//.test(target.pathname)) return href;
    return target.pathname + target.search + target.hash;
  };
}

export function MarketcapRangeLink({ href, ...props }: Omit<ComponentProps<typeof Link>, 'href'> & { href: string }) {
  const chartHref = useDetailChartHref();
  return <Link {...props} href={chartHref(href)} />;
}

export function MarketcapRangeControls({ label, period, select }: { label: string; period: string; select: (value: string) => void }) {
  return <div className={styles.controls}>
    <span className={styles.choiceCaption} aria-hidden="true">기간</span>
    <div className={styles.choices} role="group" aria-label={label}>
      {marketcapPeriods.map(([id, text]) => <button key={id} type="button" aria-pressed={period === id} onClick={() => select(id)}>{text}</button>)}
    </div>
  </div>;
}
