import { formatBusinessValue } from "@/lib/business-analysis";
import { layoutRankingQuote, type RankingTableRow } from "@/lib/ranking-quote-layout";
import { RankingRate } from "./ranking-row-parts";
import { RankingSparklineEndpoint } from "./ranking-sparkline-endpoint";
import styles from "./ranking-view.module.css";

export function RankingQuote({ row }: { row: RankingTableRow }) {
  const layout = "trend" in row ? row.trend : layoutRankingQuote(row.prices);
  const direction = row.rate == null || row.rate === 0 ? "flat" : row.rate > 0 ? "up" : "down";
  const price = row.close == null ? "가격 정보 없음" : `${formatBusinessValue(row.close)}원`;
  return <div className={styles.responsiveQuote}>
    <span className={styles.price}>{price}</span>
    <RankingRate row={row} />
    <span className={`${styles.quotePlot} ${styles.sparkline}`} data-direction={direction} role="img"
      aria-label={layout.segments.length ? `${row.name} 주가 추이` : "가격 추이 정보 없음"}>
      {layout.segments.length ? <span className={styles.quoteSeries}>
        <svg viewBox={layout.viewBox} preserveAspectRatio="none" aria-hidden="true">
          {layout.segments.map((points, index) => <polyline key={index} points={points}
            fill="none" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />)}
        </svg>
        {/* Without a viewBox the isolated points keep a 2px radius at every aspect ratio. */}
        {layout.isolated.length > 0 && <svg aria-hidden="true">
          {layout.isolated.map(({ left, top }, index) =>
            <circle key={index} cx={`${left}%`} cy={`${top}%`} r={2} fill="currentColor" />)}
        </svg>}
        {layout.endpoint && <RankingSparklineEndpoint identity={row.id} {...layout.endpoint} />}
      </span> : <span className={styles.noTrend}>—</span>}
    </span>
  </div>;
}
