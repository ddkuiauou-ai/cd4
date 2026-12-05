"use client";

import { memo, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { formatRankingRate } from "@/lib/ranking-view";
import { Name, rateTone } from "./dashboard-arena-stock";
import styles from "./dashboard-arena.module.css";

type OverallRow = {
  id: string; name: string; href: string | null; place: number; tied: boolean; total: number; close: string; rate: number | null;
  logoKey?: string | null;
  divisions: readonly { label: string; metric: string; rank: number; value: string; raw: string }[];
};

export type OverallContent = { rows: readonly OverallRow[]; empty: string };

const scrollLeadIn = 1350;
const millisecondsPerRow = 3150;
const lastRowHold = 1800;

function Winner({ row }: { row: OverallRow }) {
  const { place, tied, close, rate, total, divisions } = row;
  return <>
    <div className={styles.winnerName}>
      <p className={styles.winnerPlace}>종합 <span className={styles.eventRank} data-arena-summary-value="place" data-rank={place}>{tied && "공동 "}{place}위</span></p>
      <strong data-arena-summary-value="name"><Name entry={row} size={34} /></strong>
      <dl className={styles.winnerQuote}>
        <dt>종가</dt><dd data-arena-summary-value="close">{close}</dd>
        <dt>전일 대비</dt><dd className={rateTone(rate)} data-arena-summary-value="rate">{formatRankingRate(rate)}</dd>
      </dl>
    </div>
    <dl className={styles.winnerTotal}>
      <dt>합계</dt><dd className={styles.sum} data-arena-summary-value="total">{total}</dd>
    </dl>
    <dl className={styles.scoreBreakdown}>{divisions.map(({ label, metric, rank }) => <div key={metric}>
      <dt>{label}</dt><dd className={styles.eventRank} data-arena-summary-value={metric} data-rank={rank}>{rank}위</dd>
    </div>)}</dl>
  </>;
}

const ScoreCells = memo(function ScoreCells({ row }: { row: OverallRow }) {
  const { place, tied, divisions, total, rate } = row;
  const tone = rateTone(rate);
  return <>
    <td className={styles.scorePlace}>{tied && <small>공동</small>}<span className={styles.eventRank} data-rank={place}>{place}위</span></td>
    <th scope="row"><Name entry={row} /></th>
    {divisions.map(division => <td key={division.metric}>
      <span className={styles.mobileDivision} aria-hidden="true">{division.label}</span>
      <strong className={`${styles.scoreRank} ${styles.eventRank}`} data-rank={division.rank}>{division.rank}위</strong>
      <span className={styles.scoreValues}><strong>{division.value}</strong><span>{division.raw}</span></span>
    </td>)}
    <td className={styles.scoreTotal}><span className={styles.mobileDivision} aria-hidden="true">합계</span>{total}</td>
    <td className={tone ? `${styles.scoreChange} ${tone}` : styles.scoreChange}><span className={styles.mobileDivision} aria-hidden="true">전일 대비</span>{formatRankingRate(rate)}</td>
  </>;
});

function scrollRange(list: HTMLElement) {
  return Math.max(0, list.scrollHeight - list.clientHeight);
}

function rowAtOffset(offset: number, range: number, last: number) {
  return Math.round(Math.max(0, Math.min(1, offset / range)) * last);
}

export function DashboardArenaOverall({ content, running, repeat }: { content: OverallContent; running: boolean; repeat: boolean }) {
  const { rows, empty } = content;
  const list = useRef<HTMLDivElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const previousSummary = useRef(new Map<string, string | null>());
  const stopScroll = useRef<(() => void) | null>(null);
  const [active, setActive] = useState(0);
  const activeRow = rows[active];
  const currentRow = useEffectEvent(() => active);

  useLayoutEffect(() => {
    const previous = previousSummary.current;
    const values = new Map<string, string | null>();
    const changes: Animation[] = [];
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    for (const value of summary.current?.querySelectorAll<HTMLElement>("[data-arena-summary-value]") ?? []) {
      const field = value.dataset.arenaSummaryValue!;
      values.set(field, value.textContent);
      if (previous.has(field) && previous.get(field) !== value.textContent && value.animate) {
        changes.push(value.animate([{ opacity: reduceMotion ? .86 : .74 }, { opacity: 1 }],
          { duration: reduceMotion ? 130 : 180, easing: "ease-out" }));
      }
    }
    previousSummary.current = values;
    return () => changes.forEach(animation => animation.cancel());
  }, [activeRow]);

  useEffect(() => {
    const viewport = list.current;
    if (!running || !viewport || rows.length < 2) return;
    const body = viewport.querySelector("tbody");
    if (!body) return;
    const last = rows.length - 1;
    let selected = currentRow();
    let firstRank = selected;
    let startOffset = viewport.scrollTop;
    let range = 0;
    let pixelsPerMillisecond = 0;
    let animation: Animation | undefined;
    let firstFrame: number | undefined;
    let started = false;
    let frame = 0;
    let restart: number | undefined;
    const animatedOffset = () => Math.min(range, startOffset + Number(animation?.currentTime ?? 0) * pixelsPerMillisecond);
    const settle = () => {
      if (!animation) return;
      viewport.scrollTop = animatedOffset();
      animation.cancel();
      animation = undefined;
    };
    const resize = () => {
      if (!started) return;
      window.cancelAnimationFrame(frame);
      settle();
      begin();
    };
    const scroll = (now: number) => {
      firstFrame ??= now;
      const elapsed = now - firstFrame;
      const position = animation ? animatedOffset() : Math.min(range, startOffset + elapsed * pixelsPerMillisecond);
      const rankPosition = Math.min(last, firstRank + elapsed / millisecondsPerRow);
      if (range > 0 && !animation) viewport.scrollTop = position;
      const index = range > 0 ? rowAtOffset(position, range, last) : Math.round(rankPosition);
      if (index !== selected) {
        selected = index;
        setActive(index);
      }
      if (range > 0 ? position < range : rankPosition < last) frame = window.requestAnimationFrame(scroll);
      else if (repeat) {
        settle();
        started = false;
        restart = window.setTimeout(() => {
          viewport.scrollTop = 0;
          selected = 0;
          setActive(0);
          begin(0);
        }, lastRowHold);
      } else stop();
    };
    const begin = (rank = currentRow()) => {
      started = true;
      firstRank = rank;
      firstFrame = undefined;
      startOffset = viewport.scrollTop;
      range = scrollRange(viewport);
      pixelsPerMillisecond = body.getBoundingClientRect().height / rows.length / millisecondsPerRow;
      const distance = range - startOffset;
      // A native scroll offset rounds to whole pixels. Animate the body independently of the sticky header.
      if (distance > 0 && pixelsPerMillisecond > 0 && body.animate) {
        animation = body.animate([{ transform: "translateY(0)" }, { transform: `translateY(-${distance}px)` }],
          { duration: distance / pixelsPerMillisecond, easing: "linear", fill: "both" });
      }
      frame = window.requestAnimationFrame(scroll);
    };
    const timer = window.setTimeout(begin, startOffset > 0 || selected > 0 ? 0 : scrollLeadIn);
    const stop = () => {
      window.clearTimeout(timer);
      window.clearTimeout(restart);
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      settle();
      stopScroll.current = null;
    };
    window.addEventListener("resize", resize);
    stopScroll.current = stop;
    return () => stopScroll.current?.();
  }, [rows, running, repeat]);

  if (!rows.length) return <p className={styles.empty}>{empty}</p>;
  const takeControl = () => stopScroll.current?.();
  return <div className={styles.overall} onFocusCapture={takeControl}>
    <div ref={summary} className={styles.winner} data-arena-winner>{activeRow && <Winner row={activeRow} />}</div>
    <div ref={list} className={`${styles.scoreList} hide-scrollbar`} role="region" aria-label="가치·배당 종합 순위 목록" tabIndex={0}
      onPointerDown={takeControl} onWheel={takeControl}
      onScroll={event => {
        const viewport = event.currentTarget;
        const range = scrollRange(viewport);
        if (range > 0) {
          // Use the full scroll range so the final visible row can be selected at the bottom.
          const index = rowAtOffset(viewport.scrollTop, range, rows.length - 1);
          if (index !== active) setActive(index);
        }
      }}>
      <table role="table" aria-label="가치·배당 종합 상위 순위">
        <colgroup><col className={styles.placeColumn} /><col className={styles.nameColumn} />
          <col span={2} /><col className={styles.dividendColumn} /><col className={styles.totalColumn} /><col className={styles.changeColumn} /></colgroup>
        <thead><tr><th scope="col">순위</th><th scope="col">종목</th>
          <th scope="col">이익<small>PER · EPS</small></th><th scope="col">자산<small>PBR · BPS</small></th>
          <th scope="col">배당<small>수익률 · 주당배당금</small></th><th scope="col">합계</th>
          <th scope="col">전일 대비</th></tr></thead>
        <tbody role="rowgroup">{rows.map((row, index) => <tr role="row" key={row.id} data-arena-place={row.place}
          aria-current={index === active || undefined}><ScoreCells row={row} /></tr>)}</tbody>
      </table>
    </div>
  </div>;
}
