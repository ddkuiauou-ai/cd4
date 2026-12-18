"use client";

import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTheme } from "next-themes";
import { formatBusinessValue, type BusinessValue } from "@/lib/business-analysis";
import { formatInvestorAmount } from "@/lib/investor-number";
import {
  analysisBounds, candleIntervals, groupCandleHistory, prepareCandleHistory, priceMarks, type AveragePoint,
  type CandleDay, type CandleHistory, type CandleInterval, type PriceRange,
} from "./chart-candlestick-data";
import { createCandlePlot } from "./chart-candlestick-plot";
import styles from "./detail-chart.module.css";
import reading from "./detail-reading.module.css";
import view from "./chart-candlestick.module.css";

interface CandlestickPoint {
  time: number | string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number | string | bigint | null;
  warmupOnly?: boolean;
  source?: {open: BusinessValue;high: BusinessValue;low: BusinessValue;close: BusinessValue;volume: BusinessValue};
}

interface CandlestickChartProps {
  movingAverageValues?: AveragePoint[];
  data?: CandlestickPoint[];
  history?: CandleHistory;
}

// Existing scoped callers may include warm-up rows and exact source strings.
const seoulDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
});
function legacyRows(data: readonly CandlestickPoint[]) {
  return data.map(point => ({
    ...point, ...point.source,
    date: typeof point.time === "number" && Number.isFinite(point.time)
      ? seoulDate.format(point.time * 1000) : point.time,
    volume: point.source ? point.source.volume : point.volume?.toString(),
  }));
}

function amount(value?: BusinessValue) {
  return value == null ? "—" : formatBusinessValue(value) + "원";
}

function PriceReading({ day, time, inspecting, metric, interval, close, inProgress }: {
  day?: CandleDay; time: string; inspecting: boolean; metric?: string;
  interval: CandleInterval; close: BusinessValue; inProgress: boolean;
}) {
  const unit = interval === "year" ? "년" : candleIntervals[interval];
  const grouped = interval !== "day";
  return <>
    <div className={view.legend}>
      <span>5{unit}선 <b>{formatInvestorAmount(day?.average5, "원")}</b></span>
      <span>10{unit}선 <b>{formatInvestorAmount(day?.average10, "원")}</b></span>
    </div>
    <div className={view.reading}>
      <div className={view.readingTitle}>
        <strong>{inspecting ? "탐색" : "선택"} <time dateTime={time}>{time}</time>
          {grouped && <> · 당일 종가 {amount(close)}</>}
          {metric && <> · {metric}</>}
        </strong>
      </div>
      <div className={view.readingTitle}>
        {grouped && day && <strong>
          {candleIntervals[interval]}봉 {day.firstDate} ~ {day.lastDate}{inProgress && " · 연중"}
        </strong>}
        <span>거래량{grouped && " 합계"} {day?.volume == null ? "—" : formatBusinessValue(day.volume) + "주"}</span>
      </div>
      <dl className={view.ohlc}>
        <div><dt>시가</dt><dd>{amount(day?.open)}</dd></div>
        <div><dt>고가</dt><dd>{amount(day?.high)}</dd>{day?.highDate && <dd><time>{day.highDate}</time></dd>}</div>
        <div><dt>저가</dt><dd>{amount(day?.low)}</dd>{day?.lowDate && <dd><time>{day.lowDate}</time></dd>}</div>
        <div><dt>종가</dt><dd>{amount(day?.close)}</dd></div>
      </dl>
      {close == null && <p>이 날짜의 수정종가는 제공되지 않았어요.</p>}
    </div>
  </>;
}

export function CandlestickChart({ data, movingAverageValues, history }: CandlestickChartProps) {
  // Callers can pass new callbacks or a new selection on every render; neither
  // changes the price data or the chart's viewport.
  const rows = history?.rows;
  const legacy = rows ? undefined : data;
  const prepared = useMemo(
    () => prepareCandleHistory(rows ?? legacyRows(legacy ?? []), movingAverageValues),
    [rows, legacy, movingAverageValues],
  );
  const requested = useMemo(() => analysisBounds(prepared.days, history?.start, history?.end),
    [prepared, history?.start, history?.end]);

  if (!prepared.hasPrices || !requested) {
    return <div className={`${styles.pricePlot} ${view.empty}`} role="status">
      선택 기간에 제공된 주가가 없습니다.
    </div>;
  }
  return <PricePlot data={prepared} requested={requested} history={history} />;
}

function PricePlot({ data: daily, requested: dailyRange, history }: {
  data: ReturnType<typeof prepareCandleHistory>; requested: PriceRange; history?: CandleHistory;
}) {
  const { resolvedTheme } = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ReturnType<typeof createCandlePlot> | null>(null);
  const helpId = useId();
  const interactive = Boolean(history);
  const [interval, setIntervalUnit] = useState<CandleInterval>("day");
  const data = useMemo(() => groupCandleHistory(daily, interval), [daily, interval]);
  const { days, index } = data;
  const requested = useMemo(() => ({
    from: index.get(daily.days[dailyRange.from].time)!,
    to: index.get(daily.days[dailyRange.to].time)!,
  }), [index, daily, dailyRange]);
  const [localDay, setLocalDay] = useState<string>();
  const [hover, setHover] = useState<string>();
  const [viewport, setViewport] = useState<PriceRange>();
  const visible = viewport && viewport.from >= 0 && viewport.to < days.length ? viewport : requested;
  const summary = useMemo(() => priceMarks(days, visible), [days, visible]);
  const selected = history?.selectedDate || (!history?.onSelectDate && localDay) || daily.days[dailyRange.to].time;
  const selectedIndex = index.get(selected);
  const closeAt = (time: string) => daily.days[daily.index.get(time) ?? -1]?.close ?? null;
  const selectedClose = closeAt(selected);
  const selectedOutside = selectedIndex != null && (selectedIndex < visible.from || selectedIndex > visible.to);
  const displayed = hover && index.has(hover) ? hover : selected;
  const displayedIndex = index.get(displayed);
  const displayedBar = displayedIndex == null ? undefined : days[displayedIndex];
  const visibleAll = visible.from === 0 && visible.to === days.length - 1;
  const differs = visible.from !== requested.from || visible.to !== requested.to;
  const firstDate = days[visible.from].firstDate ?? days[visible.from].time;
  const lastDate = days[visible.to].lastDate ?? days[visible.to].time;
  const latest = days.at(-1)!;
  const yearInProgress = interval === "year" && (latest.lastDate ?? latest.time).slice(5, 7) !== "12";
  const bar = candleIntervals[interval] + "봉";

  function choose(day: string) {
    setHover(undefined);
    if (!history?.onSelectDate) setLocalDay(day);
    history?.onSelectDate?.(day);
  }
  const onChoose = useEffectEvent(choose);

  useEffect(() => {
    if (!containerRef.current) return;
    const plot = createCandlePlot(containerRef.current, interactive, {
      onInspect: setHover,
      onChoose: day => onChoose(day),
      onRange: next => setViewport(previous =>
        previous?.from === next.from && previous.to === next.to ? previous : next),
    });
    chartRef.current = plot;
    return () => {
      plot.dispose();
      chartRef.current = null;
    };
  }, [interactive]);

  useEffect(() => {
    chartRef.current?.load(data, requested, selected, selectedClose);
  }, [data, requested, selected, selectedClose, interactive]);

  useEffect(() => {
    chartRef.current?.annotate(summary.marks);
  }, [summary, interactive]);

  useEffect(() => {
    // Read after next-themes applies its root class in the parent effect.
    const frame = requestAnimationFrame(() => chartRef.current?.theme());
    return () => cancelAnimationFrame(frame);
  }, [resolvedTheme, interactive]);

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const { from, to } = visible;
    const at = selectedIndex == null || selectedOutside ? to : selectedIndex;
    const span = to - from + 1;
    switch (event.key) {
      case "ArrowLeft": choose(days[Math.max(0, at - 1)].time); break;
      case "ArrowRight": choose(days[Math.min(days.length - 1, at + 1)].time); break;
      case "Home": choose(days[from].time); break;
      case "End": choose(days[to].time); break;
      case "0": chartRef.current?.showAll(); break;
      case "+":
      case "=":
      case "-": {
        const size = Math.min(days.length, Math.max(4, Math.round(span * (event.key === "-" ? 2 : .5))));
        // The bar positions run from 0 through span - 1, including both endpoints.
        const ratio = (at - from) / Math.max(1, span - 1);
        const start = Math.min(days.length - size, Math.max(0, at - Math.round(ratio * (size - 1))));
        chartRef.current?.show({ from: start, to: start + size - 1 });
        break;
      }
      default: return;
    }
    event.preventDefault();
  }

  return <div className={view.window}>
    {interactive && <>
      <div role="group" aria-label="주가 봉 단위" className={view.intervals}>
        {(Object.keys(candleIntervals) as CandleInterval[]).map(key => <button type="button" key={key}
          aria-pressed={interval === key} onClick={() => {
            if (key === interval) return;
            setHover(undefined);
            setViewport(undefined);
            setIntervalUnit(key);
          }}>{candleIntervals[key]}봉</button>)}
      </div>
      <div className={view.range}>
        <strong>{firstDate} ~ {lastDate}</strong>
        <span>{bar} {formatBusinessValue(summary.count)}개{yearInProgress && visible.to === days.length - 1 && " · 연중 포함"}</span>
        <span className={view.scope}>
          {interval !== "day" ? `지표 ${history?.periodLabel ?? "선택 기간"} · 수정주가는 ${bar} 단위로 표시`
            : differs ? `지표 ${history?.periodLabel ?? "분석 기간"} · 수정주가 ${visibleAll ? "전체" : "선택 구간"}`
              : `지표와 수정주가 · ${history?.periodLabel ?? "같은 기간"}`}
        </span>
      </div>
      <p id={helpId} className={view.help}>
        <span className={view.mouse}>휠로 확대·축소 · 드래그로 이동 · <strong>Shift + 드래그</strong>로 구간 확대 · 더블클릭으로 전체 보기</span>
        <span className={view.touch}>두 손가락으로 확대·축소 · 좌우로 이동 · 두 번 탭해 전체 보기</span>
        <span className="sr-only"> 방향키로 날짜 선택, 더하기와 빼기로 배율 변경, 0으로 전체 보기</span>
      </p>
      <div className={reading.marks} role="group" aria-label="보이는 구간의 최저·최고·최근 주가">
        {summary.marks.map(mark => <button type="button" key={mark.label}
          onClick={() => choose(mark.date)} aria-pressed={mark.date === selected}>
          <span>{mark.label}</span><strong>{amount(mark.value)}</strong>
          <time dateTime={mark.date}>{mark.date}</time>
        </button>)}
        {!summary.count && <p className={view.noClose}>보이는 구간에 수정종가가 없습니다.</p>}
      </div>
    </>}
    <div className={`${styles.pricePlot} ${view.plot}`} role="group"
      aria-label={interactive ? `수정주가 ${bar}과 거래량` : "주가와 거래량"}
      tabIndex={interactive ? 0 : undefined} onKeyDown={interactive ? keyDown : undefined}
      aria-describedby={interactive ? helpId : undefined}>
      <div ref={containerRef} className={view.canvas} />
    </div>
    <PriceReading time={displayed} day={displayedBar} interval={interval} close={closeAt(displayed)}
      inProgress={yearInProgress && displayedBar === latest}
      metric={history?.metricAt?.(displayed)} inspecting={displayed !== selected} />
    {interactive && <>
      <span className="sr-only" aria-live="polite">
        선택 {selected} 종가 {amount(selectedClose)}
      </span>
      {selectedOutside && <p>선택일은 보이는 구간 밖에 있어요.</p>}
      {summary.partial > 0 && <p>
        {summary.count === summary.partial ? "이 구간은 종가 기준으로 비교해요."
          : `시가·고가·저가를 확인할 수 없는 ${bar} ${formatBusinessValue(summary.partial)}개는 고가·저가 비교에서 제외했어요.`}
      </p>}
    </>}
  </div>;
}
