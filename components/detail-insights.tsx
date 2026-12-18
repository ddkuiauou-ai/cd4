'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { businessChangePercent, subtractBusinessValues, type BusinessValue } from '@/lib/business-analysis';
import { DETAIL_METRICS, detailAnnualRows, type DetailMetric, type DetailObservation as Row } from '@/lib/detail-presentation';
import { medianRevisits, observed, quantiles, valueRuns } from '@/lib/detail-reading';
import { amount, number, useReading } from './detail-reading';
import type { DetailSurfaceProps } from './detail-surface';
import s from './detail-reading.module.css';

export const insightTitles: Record<DetailMetric,string> = {
  marketcap: '시총 성장과 거래 회전율', per: '평소 범위와 EPS 변화', pbr: '주가와 순자산 변화',
  eps: '이익 변화와 고점 회복', bps: '순자산의 성장 속도', div: '배당금과 주가의 영향', dps: '증감액과 수익률 변화',
};

type Props = Pick<DetailSurfaceProps, 'company' | 'security' | 'prices' | 'companyPage'> & { rows: Row[]; companion: Row[] };
function pct(a: BusinessValue, b: BusinessValue) {
  const change = businessChangePercent(a,b);
  return change == null ? '—' : number(Number(change), true) + '%';
}

function ObservationRows({ columns, entries }: { columns: string[]; entries: { date: string; cells: ReactNode[] }[] }) {
  const { day, selectDay } = useReading()!;
  if (!entries.length) return null;
  return <div className={s.rows}>
    <div>{columns.map(text => <span key={text}>{text}</span>)}</div>
    {entries.map(({ date, cells }) => <button type="button" key={date} aria-pressed={day === date} onClick={() => selectDay(date)}>
      <time>{date}</time>{cells.map((value,i) => <span key={i}>{value}</span>)}
    </button>)}
  </div>;
}

function Stay({ rows, lower, upper, caption }: {rows: Row[]; lower: number; upper: number; caption: string}) {
  const { day, selectDay } = useReading()!;
  const groups: { date: string; last: string; level: string; count: number }[] = [];
  let below = 0, above = 0;
  for (const row of rows) {
    const level = row.value == null ? 'missing' : Number(row.value) < lower ? 'low' : Number(row.value) > upper ? 'high' : 'middle';
    if (level === 'low') below++;
    if (level === 'high') above++;
    const tail = groups.at(-1);
    if (tail?.level === level) { tail.count++; tail.last = row.date; }
    else groups.push({ date: row.date, last: row.date, level, count: 1 });
  }
  const last = groups.at(-1);
  return <div>
    <p>{caption}</p>
    <div className={s.stripe} role="group" aria-label="구간별 첫 관측일 선택">
      {groups.map(g => <button key={g.date} type="button" title={g.date + ' ~ ' + g.last + ' · ' + g.count + '일'}
        aria-label={g.date + '부터 ' + g.count + '일'} data-level={g.level}
        aria-pressed={day >= g.date && day <= g.last} style={{ flex: g.count }} onClick={() => selectDay(g.date)} />)}
    </div>
    <div className={s.edge}><span style={{color:'var(--chart-2)'}}>미만 {number(below)}일</span>
      {last && <span>최근 {last.level === 'low' ? '미만' : last.level === 'high' ? '초과' : last.level === 'middle' ? '범위 내' : '비교 제외'} {number(last.count)}일째</span>}
      <span style={{color:'var(--market-up)'}}>초과 {number(above)}일</span></div>
    {groups.some(g => g.level === 'missing') && <p className={s.note}>빗금은 미제공 또는 양수 배수가 없어 비교에서 제외한 날입니다.</p>}
  </div>;
}

function Revisit({ rows }: {rows: Row[]}) {
  const { hits, attempts } = useMemo(() => medianRevisits(rows), [rows]);
  if (!attempts) return null;
  return <div className={s.summary}>
    <strong>60거래일 안에 당시 중앙값에 닿거나 넘어간 경우 {hits} / {attempts}회</strong>
    <div className={s.bar}><i style={{ width: 100 * hits / attempts + '%' }} /></div>
    <p className={s.note}>직전 750거래일의 가운데 50%를 벗어난 날부터 관측했습니다. 이후 60거래일이 겹치거나 자료가 빈 구간은 제외합니다. 미래 확률로 해석할 수 없습니다.</p>
  </div>;
}

function Multiples({ rows, companion }: Pick<Props, 'rows'|'companion'>) {
  const { metric, priceAt, shortHistory } = useReading()!;
  const positive = rows.map(row => Number(row.value) > 0 ? row : { ...row, value: null });
  const stats = quantiles(positive);
  const values = observed(positive);
  if (!stats) return <p className={s.note}>비교 가능한 양수 배수가 없습니다.</p>;
  const earnings = metric === 'per';
  const last = values[values.length - 1];
  const mean = values.reduce((n,r) => n + Number(r.value),0) / stats.n;
  const sd = Math.sqrt(values.reduce((n,r) => n + (Number(r.value) - mean) ** 2, 0) / stats.n);
  const below = values.filter(r => Number(r.value) <= Number(last.value)).length;
  const dates = new Map(rows.map((r,i) => [r.date,i]));
  const changes = valueRuns(companion).filter(r => r.prior);
  const aligned = observed(companion).filter(r => priceAt(r.date) != null);
  const first = aligned[0], end = aligned.at(-1);
  return <>
    {!earnings && first && end && first !== end && <>
      <strong>수정종가 {pct(priceAt(first.date),priceAt(end.date))} · BPS {pct(first.value,end.value)}</strong>
      <p className={s.note}>두 값이 모두 있는 날 기준 · {first.date} ~ {end.date}</p>
    </>}
    {shortHistory ? <div className={s.summary}>
      <strong>제공 {number(stats.n)}일 · {stats.n === 1 ? amount(stats.low,metric)
        : <>최저 {amount(stats.low,metric)} · 최고 {amount(stats.high,metric)}</>}</strong>
      <p className={s.note}>기록이 1년 미만이라 실제 관측 범위만 표시합니다.</p>
    </div> : <>
      <Stay rows={positive} lower={earnings ? stats.q1 : 1} upper={earnings ? stats.q3 : 1}
        caption={earnings ? '가운데 50% · ' + number(stats.q1) + ' ~ ' + number(stats.q3) + '배' : '순자산 대비 1배 기준'} />
      <p>최근 {amount(last.value,metric)} 이하 {number(below)}일 ({number(100 * below / stats.n)}%)
        {sd > 0 && <> · 평균 대비 {number((Number(last.value) - mean) / sd,true)}σ</>}</p>
      <p className={s.note}>양수 배수 {number(stats.n)}일 기준 · 과거 관측 비율이며 미래 확률과 다릅니다.</p>
      {earnings && <Revisit rows={positive} />}
    </>}
    {earnings && changes.length > 0 && <>
      <h3>EPS가 바뀐 첫 관측일</h3>
      <ObservationRows columns={['첫 관측', 'EPS', '직전 PER', '당일 PER']} entries={changes.reverse().map(r => {
        const i = dates.get(r.first.date);
        return { date: r.first.date, cells: [amount(r.first.value,'eps'), amount(i ? rows[i - 1].value : null,'per'), amount(i != null ? rows[i].value : null,'per')] };
      })} />
    </>}
  </>;
}

function BookGrowth({rows}: {rows: Row[]}) {
  const { priceAt } = useReading()!;
  const years = observed(detailAnnualRows(rows,'bps')).reverse();
  const pairs = years.filter(r => Number(priceAt(r.date)) > 0);
  const first = pairs[0], last = pairs.at(-1);
  const year = (date: string) => Number(date.slice(0,4));
  const growth = (a: BusinessValue, b: BusinessValue, n: number) => Number(a) > 0 && Number(b) > 0 && n > 0
    ? number(100 * ((Number(b) / Number(a)) ** (1 / n) - 1), true) + '%' : '—';
  if (years.length < 2) return <p className={s.note}>연말값이 두 번 이상 있어야 연평균 성장률을 비교할 수 있습니다.</p>;
  const rolling = years.flatMap(row => {
    const base = years.find(r => year(r.date) === year(row.date) - 3);
    return base ? [{ date: row.date, cells: [amount(row.value,'bps'), growth(base.value,row.value,3), growth(priceAt(base.date),priceAt(row.date),3)] }] : [];
  });
  return <>
    {first && last && first !== last && <>
      <strong>연평균 BPS {growth(first.value,last.value,year(last.date)-year(first.date))} · 수정종가 {growth(priceAt(first.date),priceAt(last.date),year(last.date)-year(first.date))}</strong>
      <p className={s.note}>같은 연말끼리의 복리 성장률 · {first.date} ~ {last.date}</p>
    </>}
    {rolling.length > 0 && <><h3>각 연말까지 3년간 연평균 성장률</h3>
      <ObservationRows columns={['연말','BPS','BPS 성장','주가 성장']} entries={rolling.reverse()} /></>}
    {pairs.length < 2 && !rolling.length && <p className={s.note}>같은 날의 연말 BPS와 수정종가가 부족합니다.</p>}
  </>;
}

function Changes({ rows, metric }: { rows: Row[]; metric: 'eps'|'dps' }) {
  const changes = valueRuns(rows).filter(r => r.prior);
  const increases = changes.filter(r => Number(r.first.value) > Number(r.prior!.value)).length;
  const ends = observed(detailAnnualRows(rows,metric)).reverse();
  const diffs = ends.flatMap((row,i) => i && Number(row.date.slice(0,4)) === Number(ends[i-1].date.slice(0,4)) + 1 && row.date.slice(5,7) === '12'
    && ends[i-1].date.slice(5,7) === '12' ? [Math.abs(Number(row.value) - Number(ends[i-1].value))] : []);
  const valid = observed(rows);
  const latest = valid[valid.length - 1];
  const peak = changes.length ? valid.filter(row => row.date < changes.at(-1)!.first.date)
    .reduce<Row|undefined>((top,row) => !top || Number(row.value) > Number(top.value) ? row : top,undefined) : undefined;
  return <>
    <strong>{metric === 'dps' ? '증액' : '증가'} {increases}회 · {metric === 'dps' ? '감액' : '감소'} {changes.length - increases}회</strong>
    {metric === 'eps' && !peak && <p className={s.note}>최근 공개값과 비교할 이전 이익 고점이 부족합니다.</p>}
    {metric === 'eps' && peak && latest && Number(peak.value) > 0 &&
      <p>{peak.date} 고점 {amount(peak.value,metric)} 대비 최근 {pct(peak.value,latest.value)}
        {diffs.length > 0 && <> · 연말 간 최대 변동 폭 {number(Math.max(...diffs))}원</>}</p>}
    <ObservationRows columns={['첫 관측',DETAIL_METRICS[metric].label,'증감액','변화율']} entries={changes.reverse().map(({first,prior}) => ({
      date: first.date, cells: [amount(first.value,metric), number(Number(subtractBusinessValues(first.value, prior!.value)),true) + '원', pct(prior!.value,first.value)],
    }))} />
    <p className={s.note}>연속된 관측에서 값이 달라진 날만 셉니다. {metric === 'dps' ? '결산·지급일은 별도입니다.' : '첫 관측일은 실적 발표일과 다를 수 있습니다.'}</p>
  </>;
}

function FixedDividend({ rows, companion }: Pick<Props,'rows'|'companion'>) {
  const { metric, priceAt, day, selectDay } = useReading()!;
  const runs = valueRuns(metric === 'div' ? companion : rows);
  const selected = runs.find(r => day && day >= r.first.date && day <= r.last.date) ?? runs.at(-1);
  if (!selected) return <p className={s.note}>같은 날짜에 제공된 배당금 이력이 없습니다.</p>;
  const yields = observed(metric === 'div' ? rows : companion)
    .filter(r => r.date >= selected.first.date && r.date <= selected.last.date && priceAt(r.date) != null);
  if (!yields.length) return <p className={s.note}>해당 구간에 주가와 수익률이 함께 제공된 날이 없습니다.</p>;
  const low = yields.reduce((a,b) => Number(a.value) < Number(b.value) ? a : b);
  const high = yields.reduce((a,b) => Number(a.value) > Number(b.value) ? a : b);
  const points = [...new Set([yields[0],low,high,yields[yields.length-1]])].sort((a,b) => a.date.localeCompare(b.date));
  return <>
    <h3>주당 {amount(selected.first.value,'dps')} 유지 · 수익률 {amount(low.value,'div')} ~ {amount(high.value,'div')}</h3>
    <div className={s.group} role="group" aria-label="배당금 유지 구간">
      {runs.slice().reverse().map(r => <button type="button" key={r.first.date} aria-pressed={r === selected} onClick={() => selectDay(r.first.date)}>
        {r.first.date.slice(0,7)} · {amount(r.first.value,'dps')}</button>)}
    </div>
    <ObservationRows columns={['같은 날','수정종가','수익률','구분']} entries={points.map(r => ({ date:r.date,
      cells:[amount(priceAt(r.date),'price'), amount(r.value,'div'), r === low && r === high ? '동일' : r === low ? '최저' : r === high ? '최고' : r === yields[0] ? '시작' : '최근'] }))} />
    <p className={s.note}>수익률은 그날의 공개값입니다. 반올림이나 주식 단위 변경으로 수정종가 역산값과 차이가 날 수 있습니다.</p>
  </>;
}

function Capital({rows, company, security, prices, companyPage}: Props) {
  const { start, end, selectDay, priceAt } = useReading()!;
  const preferred = company?.securities.filter(member => member.type?.includes('우선')) ?? [];
  const common = company?.securities.find(member => member.type === '보통주');
  const [peer, setPeer] = useState('');
  const current = preferred.find(member => member.securityId === (peer || security?.securityId)) ?? preferred[0];
  const timeline = company?.registeredHistory?.filter(row => (!start || row.date >= start) && row.date <= end) ?? [];
  const records = timeline.filter(row => !row.partial);
  const compare = common && current ? records.flatMap(row => {
    const cap = row.securitiesBreakdown[current.securityId], base = row.totalMarketcap;
    if (!cap || Number(base) <= 0) return [];
    const a = Number(row.securityCloses?.[common.securityId]), b = Number(row.securityCloses?.[current.securityId]);
    return [{ date:row.date, value:100 * Number(cap) / Number(base), discount: a > 0 && b > 0 ? 100 * (1-b/a) : null }];
  }) : [];
  const stats = quantiles(compare);
  const discounts = observed(compare.map(r => ({date:r.date,value:r.discount})));
  const usual = quantiles(discounts);
  const last = compare.at(-1);
  const valid = observed(rows);
  const first = valid[0], latest = valid.at(-1);
  const active = prices.filter(r => typeof r.date === 'string' && (!start || r.date >= start) && r.date <= end && Number(r.shares) > 0 && Number(r.volume) > 0);
  const turns = active.map(row => ({date:String(row.date),value:100 * Number(row.volume)/Number(row.shares)}));
  const turnover = quantiles(turns);
  const byDate = new Map(compare.map(row => [row.date,row.value]));
  const companyStart = records[0], companyEnd = records.at(-1);
  const capAt = (id: string, index: number) => records.at(index)?.securitiesBreakdown[id] ?? null;
  const capChanges = (company?.securities ?? []).flatMap(member => {
    const value = subtractBusinessValues(capAt(member.securityId,-1), capAt(member.securityId,0));
    return value == null ? [] : [{ name:member.korName || member.name, value, id:member.securityId }];
  });
  const largest = Math.max(1,...capChanges.map(row => Math.abs(Number(row.value))));
  const shareChange = current && common && companyStart && companyEnd ? [common,current].map(member => {
    const a = companyStart.securityShares?.[member.securityId], b = companyEnd.securityShares?.[member.securityId];
    return a && b ? (member.korName || member.name) + ' ' + number(Number(a)) + ' → ' + number(Number(b)) + '주' : null;
  }).filter(Boolean) : [];
  const paired = companyPage ? [] : valid.filter(r => priceAt(r.date) != null);
  const a = paired[0], b = paired.at(-1);
  return <>
    {stats && last && current && <>
      <h3>우선주 비중과 보통주 대비 할인율</h3>
      {preferred.length > 1 && <div className={s.group}>{preferred.map(member =>
        <button key={member.securityId} type="button" aria-pressed={member === current} onClick={() => setPeer(member.securityId)}>{member.korName || member.name}</button>)}</div>}
      <button type="button" className={s.event} onClick={() => selectDay(last.date)}>{last.date} · {current.korName || current.name} 비중 {number(last.value)}%
        {' · 중앙값 대비 '}{number(last.value - stats.median,true)}%p</button>
      <Stay rows={compare} lower={stats.q1} upper={stats.q3} caption={'비중의 가운데 50% · ' + number(stats.q1) + ' ~ ' + number(stats.q3) + '%'} />
      {usual && <p>{discounts.at(-1)!.date} 할인율 {amount(discounts.at(-1)!.value,'div')} · 중앙값 {number(usual.median)}%</p>}
      <Revisit rows={timeline.map(row => ({date:row.date,value:byDate.get(row.date) ?? null}))} />
      <p className={s.note}>구성 종목이 모두 관측된 날 기준입니다. 할인율은 두 종목의 같은 날 수정종가 차이를 보통주 수정종가로 나눈 값입니다.</p>
    </>}
    {companyPage && companyStart && companyEnd && companyStart !== companyEnd && capChanges.length > 1 && <>
      <h3>합산 시총 증감액 · {companyStart.date} ~ {companyEnd.date}</h3>
      {capChanges.map(row => <div className={s.summary} key={row.id}>
        <div className={s.edge}><b>{row.name}</b><b>{Number(row.value) > 0 && '+'}{amount(row.value,'marketcap')}</b></div>
        <div className={s.bar}><i style={{ width: 100 * Math.abs(Number(row.value)) / largest + '%', background: Number(row.value) > 0 ? 'var(--market-up)' : 'var(--market-down)' }} /></div>
      </div>)}
    </>}
    {a && b && a !== b && <strong>종목 시총 {pct(a.value,b.value)} · 수정종가 {pct(priceAt(a.date),priceAt(b.date))}</strong>}
    {shareChange.length > 0 && <p className={s.note}>당시 상장주식 수 · {companyStart.date} ~ {companyEnd!.date}<br />{shareChange.join(' · ')}</p>}
    {companyPage && first && latest && first !== latest && <strong>시총 {pct(first.value,latest.value)} · {first.date} ~ {latest.date}</strong>}
    {turnover && <p>{companyPage && '대표 보통주 '}최근 거래 회전율 {number(turns.at(-1)!.value)}% · 중앙값 {number(turnover.median)}%
      <span className={s.note}> · 거래량 ÷ 당일 상장주식 수</span></p>}
  </>;
}

export function MetricInsights(props: Props) {
  const { metric } = useReading()!;
  const { rows } = props;
  if (!observed(rows).length) return <p className={s.note}>분석할 관측이 부족합니다.</p>;
  return <div className={s.stack}>
    {metric === 'marketcap' && <Capital {...props} />}
    {(metric === 'per' || metric === 'pbr') && <Multiples {...props} />}
    {metric === 'bps' && <BookGrowth rows={rows} />}
    {(metric === 'eps' || metric === 'dps') && <Changes rows={rows} metric={metric} />}
    {(metric === 'div' || metric === 'dps') && <FixedDividend {...props} />}
  </div>;
}
