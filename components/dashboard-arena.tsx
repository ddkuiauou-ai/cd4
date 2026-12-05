import { Fragment } from "react";
import { SiteDocumentLink as Link } from "@/components/site-document-link";
import { businessRatio, formatBusinessValue } from "@/lib/business-analysis";
import { arenaEntry, arenaTodayRowLimit } from "@/lib/dashboard-arena";
import type { getDashboardArena } from "@/lib/data/dashboard-arena";
import { formatRankingRate, formatRankingValue, RANKING_METRICS, type RankingRow } from "@/lib/ranking-view";
import { DashboardArenaPlayer } from "./dashboard-arena-player";
import { Name, Quote } from "./dashboard-arena-stock";
import styles from "./dashboard-arena.module.css";

type ArenaData = Awaited<ReturnType<typeof getDashboardArena>>;
type PastMetric = ArenaData["past"][number];
type ClosingGroup = ArenaData["closing"]["groups"][number];

function ClosingRanks({ group, swing, volumeMax, date }: {
  group: ClosingGroup; swing: number; volumeMax: RankingRow["volume"]; date: string;
}) {
  if (!group.rows.length) return <p className={styles.empty}>{group.label} 순위 대상 없음</p>;
  const volume = group.key === "volume";
  const color = volume ? styles.volume : group.key === "up" ? styles.up : styles.down;
  const pages = Array.from({ length: Math.ceil(group.rows.length / 3) }, (_, page) => group.rows.slice(3 * page, 3 * (page + 1)));
  return <div className={styles.marketRanks}>
    {pages.map((rows, page) => <ol key={page} start={rows[0].place} data-arena-market-page={page}
      aria-hidden={page > 0 || undefined} inert={page > 0 || undefined}>
      {rows.map(row => {
        const bar = volume ? businessRatio(row.volume, volumeMax, 3, 100) : swing ? String(Math.abs(row.rate ?? 0) / swing * 100) : null;
        return <li key={row.id} value={row.place}>
          <span className={styles.marketRank}>{row.tied && <small>공동</small>}{row.place}<span className="sr-only">위</span></span>
          <strong><Name entry={row} /></strong>
          <strong className={color}>{volume ? `${formatBusinessValue(row.volume)}주` : formatRankingRate(row.rate)}</strong>
          <p>{volume ? <Quote quote={row} date={date} /> : row.close == null ? "종가 정보 없음" : `종가 ${formatBusinessValue(row.close)}원`}</p>
          <span className={`${styles.marketBar} ${color}`} aria-hidden="true"><i style={{ width: `${bar ?? 0}%` }} /></span>
        </li>;
      })}
    </ol>)}
  </div>;
}

function PastObservation({ label, metric, date, currentDate, row }: { label: string; row: PastMetric["rows"][number] | null } &
  Pick<PastMetric, "metric" | "date" | "currentDate">) {
  return <>
    <h3>{label}{date && <small>
      <time dateTime={date}>{date}</time>
      {row && <span className={styles.pastPlace}>당시 <span className={styles.eventRank} data-rank={row.rank}>
        {row.tiedCount > 1 && "공동 "}{row.rank}위
      </span></span>}
    </small>}</h3>
    {row ? <ul><li>
      <strong className={styles.pastName}><Name entry={row} /></strong>
      <span className={styles.muted}>{formatRankingValue(metric, row.value)}</span>
      <span className={`${styles.currentRank} ${styles.eventRank}`} data-arena-current-rank data-rank={row.current?.rank}>
        {row.current ? <><span className="sr-only">현재 </span>{row.current.rank}위</> : "현재 순위 없음"}
      </span>
      {row.current && <Quote quote={row.current.quote} date={currentDate} />}
    </li></ul> : <p className={styles.muted}>당시 지표 관측 자료 없음</p>}
  </>;
}

export function DashboardArena({ data, companyRows, market, date }: { data: ArenaData; companyRows: RankingRow[]; market: string; date: string }) {
  const today = [{ metric: "marketcap" as const, date, rows: companyRows.slice(0, arenaTodayRowLimit).flatMap(row => arenaEntry(row) ?? []) }, ...data.today];
  const closing = data.closing;
  const scoreTies = new Map<number, number>();
  for (const row of data.score.scores) scoreTies.set(row.place, (scoreTies.get(row.place) ?? 0) + 1);
  const past = data.past;
  const swing = Math.max(0, ...closing.groups.slice(0, 2).flatMap(group => group.rows.map(row => Math.abs(row.rate ?? 0))));
  const volumeMax = closing.groups[2].rows[0]?.volume ?? null;
  const closingCounts = closing.sampleCount > 0
    ? `상승 ${formatBusinessValue(closing.up)} · 하락 ${formatBusinessValue(closing.down)} · 보합 ${formatBusinessValue(closing.flat)}${closing.unknown ? ` · 등락 미제공 ${formatBusinessValue(closing.unknown)}` : ""}`
    : undefined;
  return <DashboardArenaPlayer market={market} date={date} closingCounts={closingCounts} footnotes={{
    today: "기업 합산 시총의 종가와 등락률은 대표 보통주 기준입니다.",
    past: "1년 전에는 당시 관측값을 비교하고, 현재는 해당 지표의 공개 순위를 표시합니다.",
    overall: "낮은 PER·PBR, 높은 배당수익률 순으로 채점합니다. 세 부문 등수 합계가 작을수록 앞섭니다.",
    closing: closing.sampleCount > 0
      ? `코스피·코스닥 종목별 시총 순위에 공개된 보통주 ${closing.sampleCount.toLocaleString("ko-KR")}개를 기준일 시세로 비교합니다.`
      : "종목별 시총 순위가 같은 기준일에 공개되면 장 마감 순위를 표시합니다.",
  }}>
    {{
      today: today.map(({ metric, rows, date: metricDate }, index) => {
        const label = metric === "marketcap" ? index === 0 ? "기업 합산 시총" : "종목별 시총" : RANKING_METRICS[metric].label;
        const href = index === 0 ? "/marketcaps" : `/${metric}`;
        return {
          id: href,
          label,
          date: metricDate,
          metric,
          heading: <Link href={href} prefetch={false}>{label}</Link>,
          note: metricDate && metricDate !== date ? <p className={styles.muted}><time dateTime={metricDate}>{metricDate}</time> 공개 기준</p> : null,
          empty: metricDate ? "공개 순위 대상 없음" : "순위 미공개",
          entries: rows.map(({ id, name, href, rank, value, quote, logoKey }) => ({ id, name, href, rank, value, quote, logoKey })),
        };
      }),
      past: [
        { id: "company", faces: [
          <Fragment key="company"><h3>기업 합산 시총</h3><p className={styles.muted}>당시 기업 합산 순위 자료 없음</p></Fragment>,
        ] },
        ...past.map(({ metric, date: pastDate, currentDate, rows }) => {
          const label = metric === "marketcap" ? "종목별 시총" : RANKING_METRICS[metric].label;
          return { id: metric, faces: (rows.length ? rows : [null]).map(row =>
            <PastObservation key={row?.rank ?? "empty"} label={label} metric={metric} date={pastDate} currentDate={currentDate} row={row} />) };
        }),
      ],
      overall: {
        empty: data.score.ready ? "비교 조건을 충족하는 보통주가 없습니다." : "여섯 지표가 같은 기준일에 공개되면 종합 순위를 표시합니다.",
        rows: data.score.scores.map(({ entry, place, divisions, total }) => {
          const tied = (scoreTies.get(place) ?? 0) > 1;
          const quote = entry.quote?.priceDate === date ? entry.quote : undefined;
          return {
            id: entry.id,
            name: entry.name,
            href: entry.href,
            logoKey: entry.logoKey,
            place,
            tied,
            total,
            close: quote?.close == null ? "—" : `${formatBusinessValue(quote.close)}원`,
            rate: quote?.rate ?? null,
            divisions: divisions.map(({ label, metric, source, rank, value, raw }) => ({
              label, metric, rank, value: formatRankingValue(metric, value), raw: formatRankingValue(source, raw),
            })),
          };
        }),
      },
      closing: <div className={styles.marketGrid}>{closing.groups.map(group => <section key={group.key} data-arena-market-group={group.key}>
        <div className={styles.marketContent} data-arena-market-content>
          <h3>{group.label}</h3>
          <ClosingRanks group={group} date={date} swing={swing} volumeMax={volumeMax} />
        </div>
      </section>)}</div>,
    }}
  </DashboardArenaPlayer>;
}
