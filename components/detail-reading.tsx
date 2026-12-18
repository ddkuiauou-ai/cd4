'use client';

import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { businessChangePercent, formatBusinessValue, formatMarketcapAmount, subtractBusinessValues, type BusinessValue } from '@/lib/business-analysis';
import { DETAIL_METRICS, detailAnnualRows, sourceValue, type DetailMetric, type DetailObservation as Row } from '@/lib/detail-presentation';
import { type comparisonHistory, horizons, observed, periodStart, quantiles, valueRuns } from '@/lib/detail-reading';
import { useObservationDate, selectObservation } from './marketcap-chart-range';
import { pairedMetric } from '@/lib/static-detail-contract';
import s from './detail-reading.module.css';

type Reading = {
  day: string;
  events: Data['events'];
  selectDay: (day: string) => void;
  period: string;
  label: string;
  start?: string;
  end: string;
  custom: boolean;
  shortHistory?: boolean;
  compactPeriod: string;
  firstMetric?: string;
  firstPrice?: string;
  firstCompanion?: string;
  selectPeriod: (period: string) => void;
  metric: DetailMetric;
  metricAt: (day: string) => string;
  priceAt: (day: string) => BusinessValue;
};
const Context = createContext<Reading | null>(null);
export const useReading = () => useContext(Context);
export const number = (value: number, signed = false) => value.toLocaleString('ko-KR', {
  maximumFractionDigits: 2, signDisplay: signed ? 'exceptZero' : 'auto',
});
export const amount = (value: BusinessValue | undefined, metric: DetailMetric | 'price') => value == null ? '미제공'
  : metric === 'marketcap' ? formatMarketcapAmount(value)
  : (typeof value === 'string' ? formatBusinessValue(value) : number(value)) + (metric === 'price' ? '원' : DETAIL_METRICS[metric].unit);

type Data = ReturnType<typeof comparisonHistory>;
type ProviderProps = Omit<Reading, 'day' | 'selectDay' | 'metricAt' | 'priceAt' | 'label' | 'compactPeriod' | 'firstMetric' | 'firstPrice' | 'firstCompanion' | 'selectPeriod'> & Pick<Data, 'rows' | 'companion'> & {
  selectPeriod: (period: string, keepDate: boolean) => void;
  prices: Record<string, unknown>[];
  children: ReactNode;
};

export function ReadingProvider({ metric, start, end, period, custom, shortHistory, selectPeriod, rows, companion, prices, events, children }: ProviderProps) {
  const picked = useObservationDate();
  const [previous, setPrevious] = useState('5Y');
  const day = picked && (!start || picked >= start) && (!end || picked <= end) ? picked : '';
  const lookup = useMemo(() => {
    const quotes = new Map(prices.map(row => [row.date, sourceValue(row.close)]));
    const metrics = new Map(rows.map(row => [row.date, row.partial ? null : row.value]));
    const pair = new Map(companion.map(row => [row.date, row.value]));
    return {
      firstMetric: rows.find(row => row.value != null)?.date,
      firstCompanion: companion.find(row => row.value != null)?.date,
      firstPrice: prices.find(row => typeof row.date === 'string' && sourceValue(row.close) != null)?.date as string | undefined,
      priceAt: (day: string) => quotes.get(day) ?? null,
      metricAt: (day: string) => {
        const value = metrics.get(day);
        const other = metric === 'marketcap' ? null : pairedMetric[metric];
        return DETAIL_METRICS[metric].label + ' ' + amount(value, metric)
          + (other ? ' · ' + DETAIL_METRICS[other].label + ' ' + amount(pair.get(day), other) : '');
      },
    };
  }, [metric, prices, rows, companion]);
  const label = custom ? '지정 기간' : shortHistory ? '전체' : horizons.find(([key]) => key === period)?.[1] ?? '3개월';
  function selectDay(date: string) {
    if (!date) return;
    const reveal = Boolean(start && date < start && !custom);
    if (reveal && period !== 'all') setPrevious(period);
    selectObservation(date, reveal);
  }
  function changePeriod(next: string) {
    if (period !== 'all') setPrevious(period);
    const cutoff = periodStart(end, next);
    selectPeriod(next, Boolean(day && (!cutoff || day >= cutoff)));
  }
  return <Context.Provider value={{ day, selectDay, start, end, period, label, metric, selectPeriod: changePeriod,
    compactPeriod: period === 'all' ? previous : period, custom, shortHistory, events, ...lookup }}>
    {children}
  </Context.Provider>;
}

/** All entry points change the same range. Keep the reader at the record that
 * initiated the change even when charts and tables above it grow or shrink. */
export function ReadingRange({ id, title, below = false }: { id: string; title: string; below?: boolean }) {
  const reading = useReading();
  const pending = useRef<{ anchor: HTMLElement; top: number } | null>(null);
  useLayoutEffect(() => {
    const position = pending.current;
    pending.current = null;
    if (!position?.anchor.isConnected) return;
    const delta = position.anchor.getBoundingClientRect().top - position.top;
    if (delta) window.scrollBy({ top: delta, behavior: 'instant' });
  }, [reading?.period]);
  if (!reading || reading.custom || reading.shortHistory) return null;
  const { period, compactPeriod, label, end, selectPeriod } = reading;
  const first = id === 'book-value' ? reading.firstCompanion
    : ['price-history', 'adjusted-close', 'annual-prices'].includes(id) ? reading.firstPrice : reading.firstMetric;
  const expanded = period === 'all';
  const cutoff = periodStart(end, compactPeriod);
  if (!first || !cutoff || first >= cutoff) {
    return below ? null : <span className={s.rangeLabel}>{label}</span>;
  }
  const Icon = expanded ? ChevronUp : ChevronDown;
  const compactLabel = horizons.find(([key]) => key === compactPeriod)?.[1] ?? '3개월';
  const action = expanded ? '최근 ' + compactLabel + '으로 접기' : '전체 기간 펼치기';
  const description = title + ' ' + label + ' · 연결된 차트와 표 ' + action;
  return <button type="button" className={below ? s.rangeBottom : s.rangeToggle}
    aria-controls={id} aria-expanded={expanded} aria-label={description} title={description}
    onClick={event => {
      const button = event.currentTarget;
      const anchor = below && !expanded ? button.closest('section') ?? button : button;
      pending.current = { anchor, top: anchor.getBoundingClientRect().top };
      selectPeriod(expanded ? compactPeriod : 'all');
    }}>
    {!below && <span>{label}</span>}<Icon size={18} aria-hidden="true" />
  </button>;
}

// Retain local minima/maxima and explicit gaps when the line is wider than the display.
function sampled(rows: Row[], width: number) {
  const stride = Math.ceil(rows.length / width);
  if (stride <= 1) return rows.map((_, i) => i);
  const indices = new Set([0, rows.length - 1]);
  for (let i = 0; i < rows.length; i += stride) {
    let lo = i, hi = i;
    for (let j = i; j < Math.min(rows.length, i + stride); j++) {
      if (rows[j].value == null) { indices.add(j); continue; }
      if (rows[lo].value == null || Number(rows[j].value) < Number(rows[lo].value)) lo = j;
      if (rows[hi].value == null || Number(rows[j].value) > Number(rows[hi].value)) hi = j;
    }
    indices.add(lo); indices.add(hi);
  }
  return [...indices].sort((a, b) => a - b);
}

function path(rows: Row[], width: number, y: (v: number) => number) {
  let command = 'M';
  return sampled(rows, width).map(i => {
    const value = rows[i].value;
    if (value == null) { command = 'M'; return ''; }
    const point = command + (width * i / Math.max(rows.length - 1, 1)).toFixed(2) + ',' + y(Number(value)).toFixed(2);
    command = 'L';
    return point;
  }).join('');
}

function PeriodButton({ id, label, rows }: { id: string; label: string; rows: Row[] }) {
  const reading = useReading()!;
  const { metric, end, period, selectPeriod } = reading;
  const from = periodStart(end, id);
  const series = useMemo(() => {
    const window = rows.filter(row => (!from || row.date >= from) && row.date <= end);
    const data = metric === 'bps' ? detailAnnualRows(window, 'bps').reverse() :
      window.map(row => row.partial || metric === 'pbr' && Number(row.value) <= 0 ? { ...row, value: null } : row);
    const stats = quantiles(data);
    const valid = observed(data);
    const last = valid.at(-1);
    if (!stats || !last) return null;
    const change = valid.length > 1 ? businessChangePercent(valid[0].value, last.value) : null;
    const ratio = metric === 'per' || metric === 'pbr' || metric === 'div';
    const difference = Number(last.value) - stats.median;
    const result = metric === 'bps' && valid.length === 1 ? amount(last.value, metric) : ratio ? number(difference, true) + (metric === 'div' ? '%p' : '배')
      : metric === 'eps' || metric === 'dps' ? (valid.length > 1 ? number(Number(subtractBusinessValues(last.value, valid[0].value)), true) + '원' : '—')
      : change == null ? '—' : number(Number(change), true) + '%';
    const y = (v: number) => stats.low === stats.high ? 12 : 22 - 20 * (v - stats.low) / (stats.high - stats.low);
    return { result, d: data.length === 1 ? 'M36 12 H44' : path(data, 288, y), line: ratio ? y(stats.median) : undefined, first: valid[0].date, last: last.date };
  }, [from, rows, metric, end]);
  return <button type="button" aria-pressed={period === id} onClick={() => selectPeriod(id)}
    title={series && series.first + ' ~ ' + series.last || undefined}>
    <span>{label}</span>
    <small>{series?.first && <>{series.first.slice(0, 7).replace('-', '.')}부터</>}</small>
    <svg viewBox="0 0 288 24" preserveAspectRatio="none" aria-hidden="true">
      {series?.line != null && <path d={'M0 ' + series.line + ' H288'} stroke="var(--muted-foreground)" strokeDasharray="3 3" />}
      <path d={series?.d} stroke="currentColor" fill="none" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
    <strong>{series?.result ?? '—'}</strong>
  </button>;
}

export function PeriodComparison({ data, selected, current }: { data: Data; selected: Row[]; current: BusinessValue }) {
  const { metric, start, end, custom, shortHistory, selectDay, label, day, priceAt, metricAt } = useReading()!;
  const ratio = metric === 'per' || metric === 'pbr' || metric === 'div';
  const records = observed(metric === 'bps' ? detailAnnualRows(selected, 'bps').reverse() : selected);
  const stats = quantiles(metric === 'pbr' ? records.filter(row => Number(row.value) > 0) : records);
  const first = records[0], last = records.at(-1);
  // Keep this row in the layout so the first selection doesn't move a heatmap
  // away from the pointer and open the tooltip of a different month.
  const readout = day || last?.date || (shortHistory ? selected.at(-1)?.date : undefined);
  const position = (v: number) => !stats || stats.high === stats.low ? 50 : Math.max(0, Math.min(100, 100 * (v - stats.low) / (stats.high - stats.low)));
  const value = custom ? last?.value : current;
  const comparable = !shortHistory && stats && ratio && value != null && (metric === 'div' || Number(value) > 0);
  const diff = Number(value) - Number(stats?.median);
  const delta = metric === 'div' ? number(Math.abs(diff)) + '%p' : number(Math.abs(diff)) + '배';
  const change = first && last && first !== last ? businessChangePercent(first.value, last.value) : null;
  const caption = ratio ? '최근값 − 기간 중앙값' : metric === 'bps' ? '연말 간 증감률 · 연말 관측이 하나면 해당 금액' : metric === 'marketcap' ? '첫 관측 대비 증감률' : '첫 관측 대비 증감액';
  return <div className={s.stack}>
    {shortHistory && selected.length > 0 && <div className={s.summary}>
      <strong>전체 기록 · {number(selected.length)}거래일</strong>
      <p className={s.note}>{selected[0].date} ~ {selected.at(-1)?.date}
        {metric === 'bps' && !last && ' · 아직 연말 관측이 없습니다.'}</p>
    </div>}
    {!custom && !shortHistory && <>
      <div className={s.periods} role="group" aria-label="분석 기간">
        {horizons.map(([id, text]) => <PeriodButton key={id} rows={data.rows} id={id} label={text} />)}
      </div>
      <p className={s.note}>{caption} · 각 기간의 관측 범위에 맞춘 추이</p>
    </>}
    {shortHistory && metric === 'bps' && !last ? null : stats && last ? <div className={s.summary}>
      {comparable ? <>
        <strong>{custom ? '마지막 관측' : '현재'} {amount(value, metric)} · {label} 중앙값{Math.abs(diff) < .005 ? '과 같음' : '보다 ' + delta + (diff > 0 ? ' 높음' : ' 낮음')}</strong>
        <div className={s.track} aria-hidden="true">
          <i style={{ left: position(stats.q1) + '%', width: (position(stats.q3) - position(stats.q1)) + '%' }} />
          <b style={{ left: position(stats.median) + '%' }} /><em style={{ left: position(Number(value)) + '%' }} />
        </div>
        <div className={s.edge}><span>하위 25% {amount(stats.q1, metric)}</span><b>중앙 {amount(stats.median, metric)}</b><span>상위 25% {amount(stats.q3, metric)}</span></div>
      </> : <strong>{amount(first.value, metric)} {first !== last && <>→ {amount(last.value, metric)}
        {shortHistory && (metric === 'div' || metric === 'eps' || metric === 'dps')
          ? <> · {number(Number(subtractBusinessValues(last.value, first.value)), true)}{metric === 'div' ? '%p' : '원'}</>
          : change != null && <> · {number(Number(change), true)}%</>}</>}</strong>}
      {(!shortHistory || metric === 'bps' || stats.n !== selected.length) &&
        <p className={s.note}>{first.date} ~ {last.date} · {metric === 'bps' ? '연말 ' : ''}{number(stats.n)}개 관측
          {metric === 'bps' && current != null && !custom && <> · 현재 공개값 {amount(current, metric)}</>}</p>}
    </div> : <p className={s.note}>선택한 기간에 비교할 {metric === 'bps' && '연말 '}관측이 없습니다.</p>}
    {data.events.filter(e => (!start || e.day >= start) && e.day <= end).map(e =>
      <button type="button" className={s.event} key={e.day} onClick={() => selectDay(e.day)}>
        {e.day} · {e.factor > 0 ? '1 → ' + e.factor + '주 분할' : -e.factor + ' → 1주 병합'}
        {e.field && ' · ' + DETAIL_METRICS[e.field].label + (e.adjusted ? ' 이전 값 단위 환산' : ' 반영 시점 미확인, 이전 비교 제외')}
      </button>)}
    <MissingValues rows={data.raw} companion={data.companion} />
    {readout && <div className={s.readout} aria-live="polite"><time>{readout}</time><strong>{metricAt(readout)}</strong><span>수정종가 {amount(priceAt(readout),'price')}</span></div>}
  </div>;
}

function MissingValues({ rows, companion }: { rows: Row[]; companion: Row[] }) {
  const { metric, start, end, selectDay } = useReading()!;
  if (metric !== 'per' && metric !== 'pbr' && metric !== 'eps') return null;
  const raw = rows.filter(r => (!start || r.date >= start) && r.date <= end);
  const zeros = raw.filter(r => r.value != null && Number(r.value) === 0);
  const missing = raw.filter(r => r.value == null);
  const related = new Map(companion.map(row => [row.date, row.value]));
  const paired = metric !== 'pbr' && missing.every(row => related.has(row.date) && related.get(row.date) == null);
  if (!zeros.length && !missing.length) return null;
  return <div className={s.missing}>
    {metric === 'per' && <span>분포는 양수 PER 기준</span>}
    {zeros.length > 0 && <button type="button" onClick={() => selectDay(zeros.at(-1)!.date)}>원자료 0 · {number(zeros.length)}일</button>}
    {missing.length > 0 && <>
      <span>{paired ? 'PER·EPS' : DETAIL_METRICS[metric].label} 미제공 {number(missing.length)}일</span>
      <button type="button" onClick={() => selectDay(missing[0].date)}>첫날 {missing[0].date}</button>
      {missing.length > 1 && <button type="button" onClick={() => selectDay(missing.at(-1)!.date)}>마지막 {missing.at(-1)!.date}</button>}
    </>}
  </div>;
}

export function DateMarks({ rows, metric, title, annualMean = false }: { rows: Row[]; metric: DetailMetric | 'price'; title?: string; annualMean?: boolean }) {
  const reading = useReading();
  const valid = observed(rows);
  if (!reading || !valid.length) return null;
  const lo = valid.reduce((a,b) => Number(a.value) < Number(b.value) ? a : b);
  const hi = valid.reduce((a,b) => Number(a.value) > Number(b.value) ? a : b);
  const last = valid[valid.length - 1];
  const single = valid.length === 1;
  const marks = single ? [last] : [lo, hi, last];
  const labels = single ? ['관측값'] : ['최저', '최고', '최근'];
  return <div className={s.marks} role="group" aria-label={title ?? (single ? '관측일' : '최저·최고·최근 관측일')}>
    {marks.map((point, i) => <button key={i} type="button" onClick={() => reading.selectDay(point.date)} aria-pressed={reading.day === point.date}>
      <span>{annualMean ? <>{!single && labels[i] + ' · '}{point.date.slice(0, 4)}년 평균</> : labels[i]}</span>
      <strong>{amount(point.value, metric)}</strong><time dateTime={point.date}>{point.date}</time>
    </button>)}
  </div>;
}

export function PriceTrace({ rows, selected, companion, company }: { rows: Row[]; selected: Row[]; companion: Row[]; company: boolean }) {
  const { day, selectDay, metricAt, priceAt, metric, events, shortHistory } = useReading()!;
  const pair = !shortHistory && (metric === 'per' || metric === 'pbr') ? quantiles(selected.filter(row => Number(row.value) > 0)) : null;
  const base = new Map(companion.map(row => [row.date, Number(row.value)]));
  const bounds = (multiple: number) => rows.map(row => {
    const value = base.get(row.date);
    return { date: row.date, value: value && value > 0 && row.value != null ? value * multiple : null };
  });
  const lower = pair ? bounds(pair.q1) : [], upper = pair ? bounds(pair.q3) : [];
  const stats = quantiles([...rows, ...lower, ...upper]);
  const valid = observed(rows);
  if (!stats || !valid.length) return <p className={s.note}>선택한 기간에 수정종가가 없습니다.</p>;
  const y = (v: number) => 95 - 85 * (v - stats.low) / (stats.high - stats.low || 1);
  const last = valid[valid.length - 1];
  const focus = day || last.date;
  const index = rows.findIndex(row => row.date === focus);
  const x = (i: number) => i * 100 / Math.max(1, rows.length - 1);
  const hasBands = lower.some(r => r.value != null);
  return <div className={s.stack}>
    <div className={s.readout} aria-live="polite"><time>{focus}</time> <strong>{company && '보통주 '}{amount(priceAt(focus), 'price')}</strong> <span>{metricAt(focus)}</span></div>
    <div className={s.plot}>
      <svg viewBox="0 0 640 108" preserveAspectRatio="none" role="slider" tabIndex={0}
        aria-label="수정종가 관측일" aria-valuemin={1} aria-valuemax={rows.length} aria-valuenow={Math.max(1, index + 1)} aria-valuetext={focus}
        onKeyDown={e => {
          if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
          e.preventDefault();
          const i = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : index + (e.key === 'ArrowRight' ? 1 : -1);
          selectDay(rows[Math.max(0, Math.min(i, rows.length - 1))].date);
        }}
        onClick={e => {
          const box = e.currentTarget.getBoundingClientRect();
          const i = Math.round((e.clientX - box.left) * (rows.length - 1) / box.width);
          if (rows[i]) selectDay(rows[i].date);
        }}>
        {[10, 52, 95].map(v => <path key={v} d={'M0 ' + v + ' H640'} stroke="var(--border)" strokeDasharray="4 4" />)}
        {hasBands && [lower, upper].map((line, i) => <path key={i} d={path(line, 640, y)} stroke="var(--muted-foreground)" strokeDasharray="3 3" fill="none" />)}
        <path d={path(rows, 640, y)} fill="none" stroke="var(--chart-2)" strokeWidth="1.65" vectorEffect="non-scaling-stroke" />
      </svg>
      {events.map(event => {
        const i = rows.findIndex(row => row.date === event.day);
        if (i < 0) return null;
        return <button key={event.day} type="button" className={s.split} style={{ left: x(i) + '%' }}
          onClick={() => selectDay(event.day)} title={event.day}>
          {event.factor > 0 ? '분할' : '병합'}
        </button>;
      })}
      {index >= 0 && <i style={{ left: x(index) + '%' }} />}
      {['최저', '최고', '최근'].map((label, i) => {
        const point = i === 2 ? last : valid.reduce((a,b) => (i ? Number(a.value) > Number(b.value) : Number(a.value) < Number(b.value)) ? a : b);
        const pos = x(rows.indexOf(point));
        const combined = i === 2 && valid.every(r => Number(r.value) <= Number(last.value));
        const sameLow = i === 2 && valid.every(r => Number(r.value) >= Number(last.value));
        if (i === 1 && point === last || i === 0 && point === last) return null;
        return <button key={label} data-mark={i} type="button" aria-label={label + ' ' + point.date} title={amount(point.value, 'price')}
          style={{ left: pos + '%', top: y(Number(point.value)) / 1.08 + '%' }} onClick={() => selectDay(point.date)}>
          <span style={{ transform: 'translateX(-' + pos + '%)' }}>{combined ? '최고·최근' : sameLow ? '최저·최근' : label}</span></button>;
      })}
    </div>
    <div className={s.edge}><span>{rows[0].date}</span><span>{last.date}</span></div>
    <DateMarks rows={rows} metric="price" title="수정종가 기준일" />
    {hasBands && <p className={s.note}>점선은 관측일의 {metric === 'per' ? 'EPS' : 'BPS'}에 기간 {DETAIL_METRICS[metric].label}의 25·75백분위 배수를 곱한 가격입니다.</p>}
  </div>;
}

export function AmountHistory({ rows }: { rows: Row[] }) {
  const { day, selectDay, start, end } = useReading()!;
  const runs = valueRuns(rows).filter(r => (!start || r.last.date >= start) && r.first.date <= end);
  if (!runs.length) return <p className={s.note}>제공된 주당배당금이 없습니다.</p>;
  const counts = runs.map(r => (!start || r.first.date >= start) && r.last.date <= end ? r.count
    : rows.filter(row => row.date >= r.first.date && row.date <= r.last.date && (!start || row.date >= start) && row.date <= end).length);
  const max = Math.max(...counts);
  return <div className={s.stack}>
    <p className={s.note}>금액이 처음 관측된 날과 선택 기간 내 유지 일수입니다. 실제 지급일·지급 횟수와 다릅니다.</p>
    <div className={s.runs}>{runs.map(({ first, prior, last }, i) => {
      const diff = subtractBusinessValues(first.value, prior?.value ?? null);
      const change = businessChangePercent(prior?.value ?? null, first.value);
      return <button type="button" key={first.date} onClick={() => selectDay(first.date)} aria-pressed={day >= first.date && day <= last.date}>
        <span>첫 관측 <time>{first.date}</time></span>
        <strong>{amount(first.value, 'dps')}</strong>
        <b>{diff != null && <>{number(Number(diff), true)}원 {change != null && <small>({number(Number(change), true)}%)</small>}</>}</b>
        <i><em style={{ width: counts[i] * 100 / max + '%' }} /></i><span>{number(counts[i])}일</span>
      </button>;
    }).reverse()}</div>
  </div>;
}
